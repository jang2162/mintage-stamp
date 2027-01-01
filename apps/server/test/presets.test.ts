import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { builtinPresets } from '@mintage/core'
import type { ApiError, ConfigResponse, CustomPresetResponse, OutputInfo, PresetInfo, PresetSaveResponse } from '@mintage/core'
import { describe, expect, it } from 'vitest'
import { createApp } from '../src/app.ts'
import { BlobStorage } from '../src/blobs.ts'
import { loadConfig } from '../src/config.ts'
import type { Db } from '../src/db.ts'
import { JobQueue } from '../src/worker.ts'
import { rows, serverDb } from './pg.ts'
import { SECRET } from './env.ts'

const FIXTURES = new URL('../../../packages/core/test/fixtures/', import.meta.url)
const LOGO = new Uint8Array(readFileSync(new URL('images/logo.svg', FIXTURES)))

const ADMIN = 'a'.repeat(32)
const BANNER = '/api/v1/presets/custom/banner'

const DEF = {
  title: 'Store banner',
  localized: false,
  outputs: [{ name: 'banner', width: 1200, height: 600, format: 'png', alpha: true }],
  defaultTemplate: 'builtin/og-basic',
}

const DEVICE_DEF = {
  ...DEF,
  devices: {
    phone: { title: 'Phone', width: 1080, height: 1920 },
    tablet: { title: 'Tablet', width: 2048, height: 2732 },
  },
}

type App = ReturnType<typeof createApp>

async function setup() {
  const config = loadConfig({ AUTH_SECRET: SECRET, PUBLIC_URL: 'https://stamp.example.com' })
  const db = await serverDb({ admin: ADMIN })
  const blobs = new BlobStorage(mkdtempSync(join(tmpdir(), 'mintage-presets-')))
  // 시작하지 않은 큐: 작업 수를 그대로 셀 수 있다.
  const queue = new JobQueue({ db, blobs, concurrency: 1 })
  return { app: createApp({ config, db, blobs, queue }), db }
}

function call(app: App, method: string, path: string, body?: BodyInit, headers: Record<string, string> = {}, token = ADMIN) {
  return app.request(path, { method, body, headers: { Authorization: `Bearer ${token}`, ...headers } })
}

function putPreset(app: App, path: string, def: unknown, headers: Record<string, string>, token = ADMIN) {
  return call(app, 'PUT', path, JSON.stringify(def), { 'content-type': 'application/json', ...headers }, token)
}

const create = (app: App, def: unknown = DEF, path = BANNER) => putPreset(app, path, def, { 'If-None-Match': '*' })

async function issue(app: App, scope: 'read' | 'push'): Promise<string> {
  const res = await call(app, 'POST', '/api/v1/tokens', JSON.stringify({ name: scope, scope }), { 'content-type': 'application/json' })
  return ((await res.json()) as { token: string }).token
}

/** 프로젝트를 만들고 logo 원본을 올린 뒤 profiles 로 설정을 저장한다. */
async function project(app: App, slug: string, profiles: Record<string, unknown>) {
  expect((await call(app, 'PUT', `/api/v1/projects/${slug}`)).status).toBe(200)
  expect((await call(app, 'PUT', `/api/v1/projects/${slug}/sources/logo`, LOGO)).status).toBe(201)
  const config = { locales: ['en'], defaultLocale: 'en', profiles }
  const res = await call(app, 'PUT', `/api/v1/projects/${slug}/config`, JSON.stringify(config), {
    'content-type': 'application/json',
    'If-Match': '"v1"',
  })
  expect(res.status, await res.clone().text()).toBe(200)
}

const banner = (extra: Record<string, unknown> = {}) => ({
  preset: 'custom/banner',
  sources: { logo: 'logo' },
  vars: { title: 'Hello' },
  ...extra,
})
const og = { preset: 'web/og', template: 'builtin/og-basic', sources: { logo: 'logo' }, vars: { title: 'Hello' } }

const jobCount = async (db: Db, project: string): Promise<number> =>
  ((await rows(db, 'SELECT COUNT(*) AS n FROM jobs WHERE project = ?', [project]))[0] as { n: number }).n

async function outputsOf(app: App, slug: string): Promise<OutputInfo[]> {
  return (await (await call(app, 'GET', `/api/v1/projects/${slug}/outputs`)).json()) as OutputInfo[]
}

async function configOf(app: App, slug: string): Promise<ConfigResponse> {
  return (await (await call(app, 'GET', `/api/v1/projects/${slug}/config`)).json()) as ConfigResponse
}

describe('custom presets', () => {
  it('create custom preset with If-None-Match', async () => {
    const { app } = await setup()
    const res = await create(app)
    expect(res.status).toBe(201)
    expect(res.headers.get('etag')).toBe('"v1"')
    expect((await res.json()) as PresetSaveResponse).toEqual({ version: 1, projects: [] })

    const got = await call(app, 'GET', BANNER)
    expect(got.status).toBe(200)
    expect(got.headers.get('etag')).toBe('"v1"')
    expect((await got.json()) as CustomPresetResponse).toEqual({ version: 1, preset: { ...DEF, sources: [] } })

    const one = (await (await call(app, 'GET', '/api/v1/presets/custom%2Fbanner')).json()) as PresetInfo
    expect(one).toMatchObject({ id: 'custom/banner', kind: 'template', target: 'custom', version: 1, builtin: false, usedBy: [] })
  })

  it('create existing is 412', async () => {
    const { app } = await setup()
    await create(app)
    const res = await create(app, { ...DEF, title: 'Other' })
    expect(res.status).toBe(412)
    const body = (await res.json()) as ApiError & { version: number }
    expect(body.error.code).toBe('version_conflict')
    expect(body.version).toBe(1)
    expect(((await (await call(app, 'GET', BANNER)).json()) as CustomPresetResponse).preset.title).toBe('Store banner')
  })

  it('put without If-Match is 428', async () => {
    const { app } = await setup()
    await create(app)
    const res = await putPreset(app, BANNER, DEF, {})
    expect(res.status).toBe(428)
    expect(((await res.json()) as ApiError).error.code).toBe('precondition_required')
    // 판이 다르면 412.
    const stale = await putPreset(app, BANNER, DEF, { 'If-Match': '"v7"' })
    expect(stale.status).toBe(412)
    expect(((await stale.json()) as { version: number }).version).toBe(1)
    // 지우기도 If-Match 가 필요하다.
    expect((await call(app, 'DELETE', BANNER)).status).toBe(428)
  })

  it('update bumps the version', async () => {
    const { app } = await setup()
    await create(app)
    const res = await putPreset(app, BANNER, { ...DEF, title: 'New' }, { 'If-Match': '"v1"' })
    expect(res.status).toBe(200)
    expect(res.headers.get('etag')).toBe('"v2"')
    expect(((await res.json()) as PresetSaveResponse).version).toBe(2)
  })

  it('invalid preset is 422 and stores nothing', async () => {
    const { app, db } = await setup()
    const res = await create(app, { ...DEF, outputs: [{ ...DEF.outputs[0], width: 9000 }] })
    expect(res.status).toBe(422)
    const body = (await res.json()) as ApiError
    expect(body.error.code).toBe('invalid_preset')
    expect(body.error.issues?.map((i) => i.path)).toEqual(['outputs.0.width'])
    expect((await rows(db, 'SELECT COUNT(*) AS n FROM custom_presets'))[0]).toEqual({ n: 0 })
    expect((await call(app, 'PUT', '/api/v1/presets/custom/bad%2Fname', JSON.stringify(DEF), { 'If-None-Match': '*' })).status).toBe(400)
  })

  it('builtin name write is 405', async () => {
    const { app } = await setup()
    for (const id of ['appstore', 'github%2Fsocial-preview', 'custom']) {
      const put = await putPreset(app, `/api/v1/presets/${id}`, DEF, { 'If-None-Match': '*' })
      expect(put.status, id).toBe(405)
      expect(put.headers.get('allow')).toBe('GET')
      expect(((await put.json()) as ApiError).error.code).toBe('method_not_allowed')
      expect((await call(app, 'DELETE', `/api/v1/presets/${id}`, undefined, { 'If-Match': '"v1"' })).status, id).toBe(405)
    }
  })

  it('read token cannot write preset', async () => {
    const { app, db } = await setup()
    for (const scope of ['read', 'push'] as const) {
      const token = await issue(app, scope)
      expect((await putPreset(app, BANNER, DEF, { 'If-None-Match': '*' }, token)).status, scope).toBe(403)
    }
    expect((await rows(db, 'SELECT COUNT(*) AS n FROM custom_presets'))[0]).toEqual({ n: 0 })
    await create(app)
    const read = await issue(app, 'read')
    expect((await call(app, 'GET', BANNER, undefined, {}, read)).status).toBe(200)
    expect((await call(app, 'DELETE', BANNER, undefined, { 'If-Match': '"v1"' }, read)).status).toBe(403)
  })

  it('config can use custom preset', async () => {
    const { app } = await setup()
    // 프리셋이 없으면 설정 저장이 422 다.
    expect((await call(app, 'PUT', '/api/v1/projects/alpha')).status).toBe(200)
    const missing = await call(
      app,
      'PUT',
      '/api/v1/projects/alpha/config',
      JSON.stringify({ locales: ['en'], profiles: { b: banner() } }),
      {
        'content-type': 'application/json',
        'If-Match': '"v1"',
      },
    )
    expect(missing.status).toBe(422)

    await create(app, DEVICE_DEF)
    await project(app, 'alpha', { b: banner({ devices: ['phone'] }) })
    const outs = await outputsOf(app, 'alpha')
    expect(outs.map((o) => o.id)).toEqual(['b/-/phone/-'])
    expect(outs[0]).toMatchObject({ status: 'pending', bundle: false, format: 'png', error: null })
  })

  it('preset size change requeues only users', async () => {
    const { app, db } = await setup()
    await create(app)
    await project(app, 'alpha', { b: banner() })
    await project(app, 'beta', { og })
    const before = { alpha: await jobCount(db, 'alpha'), beta: await jobCount(db, 'beta') }
    const prev = (await outputsOf(app, 'alpha'))[0]!

    const res = await putPreset(app, BANNER, { ...DEF, outputs: [{ ...DEF.outputs[0], width: 1000 }] }, { 'If-Match': '"v1"' })
    expect(res.status).toBe(200)
    expect((await res.json()) as PresetSaveResponse).toEqual({ version: 2, projects: [{ project: 'alpha', queued: 1 }] })
    expect(await jobCount(db, 'alpha')).toBe(before.alpha + 1)
    expect(await jobCount(db, 'beta')).toBe(before.beta)
    expect((await outputsOf(app, 'alpha'))[0]!.fingerprint).not.toBe(prev.fingerprint)
  })

  it('preset title change requeues nothing', async () => {
    const { app, db } = await setup()
    await create(app)
    await project(app, 'alpha', { b: banner() })
    const before = await jobCount(db, 'alpha')
    const prev = (await outputsOf(app, 'alpha'))[0]!

    const res = await putPreset(
      app,
      BANNER,
      { ...DEF, title: 'Renamed', sources: [{ url: 'https://x.test', checkedAt: '2026-12-03' }] },
      {
        'If-Match': '"v1"',
      },
    )
    expect(res.status).toBe(200)
    expect(await jobCount(db, 'alpha')).toBe(before)
    expect((await outputsOf(app, 'alpha'))[0]!.fingerprint).toBe(prev.fingerprint)
  })

  it('preset edit breaking a config is 422', async () => {
    const { app, db } = await setup()
    await create(app, DEVICE_DEF)
    await project(app, 'alpha', { b: banner({ devices: ['phone', 'tablet'] }) })
    await project(app, 'beta', { b: banner({ devices: ['phone'] }) })
    const jobs = (await jobCount(db, 'alpha')) + (await jobCount(db, 'beta'))
    const configs = [await configOf(app, 'alpha'), await configOf(app, 'beta')]

    const { tablet: _, ...onlyPhone } = DEVICE_DEF.devices
    const res = await putPreset(app, BANNER, { ...DEVICE_DEF, devices: onlyPhone }, { 'If-Match': '"v1"' })
    expect(res.status).toBe(422)
    const body = (await res.json()) as ApiError & { projects: { project: string; issues: { path: string }[] }[] }
    expect(body.error.code).toBe('preset_breaks_config')
    expect(body.projects).toEqual([{ project: 'alpha', issues: [expect.objectContaining({ path: 'profiles.b.devices.1' })] }])

    const stored = (await (await call(app, 'GET', BANNER)).json()) as CustomPresetResponse
    expect(stored.version).toBe(1)
    expect(Object.keys(stored.preset.devices ?? {})).toEqual(['phone', 'tablet'])
    expect([await configOf(app, 'alpha'), await configOf(app, 'beta')]).toEqual(configs)
    expect((await jobCount(db, 'alpha')) + (await jobCount(db, 'beta'))).toBe(jobs)
  })

  it('delete preset in use is 409', async () => {
    const { app, db } = await setup()
    await create(app)
    await project(app, 'alpha', { b: banner() })
    const outs = await outputsOf(app, 'alpha')

    const res = await call(app, 'DELETE', BANNER, undefined, { 'If-Match': '"v1"' })
    expect(res.status).toBe(409)
    const body = (await res.json()) as ApiError & { usedBy: unknown }
    expect(body.error.code).toBe('preset_in_use')
    expect(body.usedBy).toEqual([{ project: 'alpha', profile: 'b' }])
    expect((await rows(db, 'SELECT COUNT(*) AS n FROM custom_presets'))[0]).toEqual({ n: 1 })
    expect((await configOf(app, 'alpha')).version).toBe(2)
    expect(await outputsOf(app, 'alpha')).toEqual(outs)
  })

  it('delete unused preset', async () => {
    const { app } = await setup()
    await create(app)
    expect((await call(app, 'DELETE', BANNER, undefined, { 'If-Match': '"v2"' })).status).toBe(412)
    const res = await call(app, 'DELETE', BANNER, undefined, { 'If-Match': '"v1"' })
    expect(res.status).toBe(204)
    expect((await call(app, 'GET', BANNER)).status).toBe(404)
    expect((await call(app, 'DELETE', BANNER, undefined, { 'If-Match': '"v1"' })).status).toBe(404)
    // 지운 이름으로 다시 만들 수 있다.
    expect((await create(app)).status).toBe(201)
  })

  it('list shows builtin flag and usedBy', async () => {
    const { app } = await setup()
    await create(app)
    await project(app, 'alpha', { b: banner(), card: og })
    const list = (await (await call(app, 'GET', '/api/v1/presets')).json()) as PresetInfo[]
    expect(list.map((p) => p.id)).toEqual([...builtinPresets.list().map((p) => p.id), 'custom/banner'])
    const byId = new Map(list.map((p) => [p.id, p]))
    expect(byId.get('custom/banner')).toMatchObject({ builtin: false, usedBy: [{ project: 'alpha', profile: 'b' }] })
    expect(byId.get('web/og')).toMatchObject({ builtin: true, usedBy: [{ project: 'alpha', profile: 'card' }] })
    expect(byId.get('appstore')).toMatchObject({ builtin: true, usedBy: [] })

    const one = await call(app, 'GET', '/api/v1/presets/web%2Fog')
    expect(one.status).toBe(200)
    expect(((await one.json()) as PresetInfo).usedBy).toEqual([{ project: 'alpha', profile: 'card' }])
    expect((await call(app, 'GET', '/api/v1/presets/nope')).status).toBe(404)
  })

  it('project token sees only its own project in usedBy', async () => {
    const { app } = await setup()
    await project(app, 'alpha', { card: og })
    await project(app, 'beta', { card: og })
    const res = await call(app, 'POST', '/api/v1/tokens', JSON.stringify({ name: 'a', scope: 'read', project: 'alpha' }), {
      'content-type': 'application/json',
    })
    const token = ((await res.json()) as { token: string }).token
    const list = (await (await call(app, 'GET', '/api/v1/presets', undefined, {}, token)).json()) as PresetInfo[]
    expect(list.find((p) => p.id === 'web/og')?.usedBy).toEqual([{ project: 'alpha', profile: 'card' }])
    const one = (await (await call(app, 'GET', '/api/v1/presets/web%2Fog', undefined, {}, token)).json()) as PresetInfo
    expect(one.usedBy).toEqual([{ project: 'alpha', profile: 'card' }])
    // 모든 프로젝트 토큰은 그대로 전부 본다.
    const all = (await (await call(app, 'GET', '/api/v1/presets')).json()) as PresetInfo[]
    expect(all.find((p) => p.id === 'web/og')?.usedBy.map((u) => u.project)).toEqual(['alpha', 'beta'])
  })

  it('text/plain table includes custom presets', async () => {
    const { app } = await setup()
    await create(app)
    for (const res of [
      await call(app, 'GET', '/api/v1/presets', undefined, { Accept: 'text/plain' }),
      await call(app, 'GET', '/api/v1/presets?format=table'),
    ]) {
      expect(res.headers.get('content-type')).toContain('text/plain')
      const text = await res.text()
      expect(text).toContain('custom/banner')
      expect(text).toContain('1200×600')
      expect(text).toContain('[appstore]')
    }
  })
})
