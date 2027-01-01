import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { canonicalJson } from '@mintage/core'
import type { ApiError, ConfigResponse, TemplateInfo } from '@mintage/core'
import { describe, expect, it } from 'vitest'
import { createApp } from '../src/app.ts'
import { BlobStorage } from '../src/blobs.ts'
import { loadConfig } from '../src/config.ts'
import { JobQueue } from '../src/worker.ts'
import { rows, serverDb } from './pg.ts'
import { SECRET } from './env.ts'

const FIXTURES = new URL('../../../packages/core/test/fixtures/', import.meta.url)
const exampleConfig = (): Record<string, any> => JSON.parse(readFileSync(new URL('project-config.example.json', FIXTURES), 'utf8'))
const TEMPLATE = JSON.parse(readFileSync(new URL('../../../packages/core/src/template/builtin/og-basic.json', import.meta.url), 'utf8'))
const OTHER_TEMPLATE = { ...TEMPLATE, layers: [{ type: 'rect', fill: '#000000' }] }

const ADMIN = 'a'.repeat(32)
const P = 'tote-notes'
const HERO = `/api/v1/projects/${P}/templates/hero`

async function setup() {
  const config = loadConfig({ AUTH_SECRET: SECRET, PUBLIC_URL: 'https://stamp.example.com' })
  const db = await serverDb({ admin: ADMIN })
  const blobs = new BlobStorage(mkdtempSync(join(tmpdir(), 'mintage-templates-')))
  // 시작하지 않은 큐: 작업이 돌지 않는다.
  const queue = new JobQueue({ db, blobs, concurrency: 1 })
  const app = createApp({ config, db, blobs, queue })
  const send = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
    app.request(path, {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: { Authorization: `Bearer ${ADMIN}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
    })
  return { app, db, send }
}

async function withProject() {
  const env = await setup()
  expect((await env.send('PUT', `/api/v1/projects/${P}`)).status).toBe(200)
  return env
}

const create = (env: Awaited<ReturnType<typeof setup>>, doc: unknown = TEMPLATE, path = HERO) =>
  env.send('PUT', path, doc, { 'If-None-Match': '*' })

async function saveConfig(env: Awaited<ReturnType<typeof setup>>, config: unknown) {
  const now = (await (await env.send('GET', `/api/v1/projects/${P}/config`)).json()) as ConfigResponse
  const res = await env.send('PUT', `/api/v1/projects/${P}/config`, config, { 'If-Match': `"v${now.version}"` })
  expect(res.status, await res.clone().text()).toBe(200)
}

const errorOf = async (res: Response) => ((await res.json()) as ApiError).error

describe('template versions', () => {
  it('template get has etag', async () => {
    const env = await withProject()
    const created = await create(env)
    expect(created.status).toBe(201)
    expect(await created.json()).toMatchObject({ version: 1, outputs: 0 })
    expect(created.headers.get('etag')).toBe('"v1"')
    const res = await env.send('GET', HERO)
    expect(res.status).toBe(200)
    expect(res.headers.get('etag')).toBe('"v1"')
    expect(canonicalJson(await res.json())).toBe(canonicalJson(TEMPLATE))
  })

  it('put without if-match is 428', async () => {
    const env = await withProject()
    const res = await env.send('PUT', HERO, TEMPLATE)
    expect(res.status).toBe(428)
    expect((await errorOf(res)).code).toBe('precondition_required')
    expect((await env.send('GET', HERO)).status).toBe(404)
  })

  it('stale template if-match is 412 with version', async () => {
    const env = await withProject()
    await create(env)
    expect((await env.send('PUT', HERO, OTHER_TEMPLATE, { 'If-Match': '"v1"' })).status).toBe(200)
    const stale = await env.send('PUT', HERO, TEMPLATE, { 'If-Match': '"v1"' })
    expect(stale.status).toBe(412)
    expect(stale.headers.get('etag')).toBe('"v2"')
    const body = (await stale.json()) as ApiError & { version: number }
    expect(body.error.code).toBe('version_conflict')
    expect(body.version).toBe(2)
    // 고치기로 없는 템플릿을 가리키면 판 0 으로 412.
    const missing = await env.send('PUT', `/api/v1/projects/${P}/templates/nope`, TEMPLATE, { 'If-Match': '"v1"' })
    expect(missing.status).toBe(412)
    expect(((await missing.json()) as { version: number }).version).toBe(0)
  })

  it('create with if-none-match', async () => {
    const env = await withProject()
    expect((await create(env)).status).toBe(201)
    // 이미 있으면 412 이고 현재 판을 싣는다.
    const again = await create(env, OTHER_TEMPLATE)
    expect(again.status).toBe(412)
    expect(((await again.json()) as { version: number }).version).toBe(1)
    expect(canonicalJson(await (await env.send('GET', HERO)).json())).toBe(canonicalJson(TEMPLATE))
  })

  it('versions and revert', async () => {
    const env = await withProject()
    await create(env)
    expect((await env.send('PUT', HERO, OTHER_TEMPLATE, { 'If-Match': '"v1"' })).status).toBe(200)

    const versions = (await (await env.send('GET', `${HERO}/versions`)).json()) as {
      version: number
      createdAt: string
      tokenName: string | null
    }[]
    expect(versions.map((v) => v.version)).toEqual([2, 1])
    expect(versions[0]!.tokenName).toBeNull()
    expect(typeof versions[0]!.createdAt).toBe('string')

    const v1 = await env.send('GET', `${HERO}/versions/1`)
    expect(v1.status).toBe(200)
    expect(canonicalJson(await v1.json())).toBe(canonicalJson(TEMPLATE))
    expect((await env.send('GET', `${HERO}/versions/9`)).status).toBe(404)

    expect((await env.send('POST', `${HERO}/revert`, { version: 1 })).status).toBe(428)
    expect((await env.send('POST', `${HERO}/revert`, { version: 1, ifMatch: '"v1"' })).status).toBe(412)
    const reverted = await env.send('POST', `${HERO}/revert`, { version: 1, ifMatch: '"v2"' })
    expect(reverted.status).toBe(200)
    expect(await reverted.json()).toMatchObject({ version: 3 })
    const now = await env.send('GET', HERO)
    expect(now.headers.get('etag')).toBe('"v3"')
    expect(canonicalJson(await now.json())).toBe(canonicalJson(TEMPLATE))
  })

  it('delete template in use is 409 and changes nothing', async () => {
    const env = await withProject()
    await create(env)
    const config = exampleConfig()
    config.profiles.og = { preset: 'web/og', template: 'project/hero', vars: { title: 'x' } }
    await saveConfig(env, config)
    const configBefore = await (await env.send('GET', `/api/v1/projects/${P}/config`)).text()

    expect((await env.send('DELETE', HERO)).status).toBe(428)
    expect((await env.send('DELETE', HERO, undefined, { 'If-Match': '"v9"' })).status).toBe(412)
    const res = await env.send('DELETE', HERO, undefined, { 'If-Match': '"v1"' })
    expect(res.status).toBe(409)
    const body = (await res.json()) as ApiError & { usedBy: { profile: string; shots: string[] | null }[] }
    expect(body.error.code).toBe('template_in_use')
    expect(body.usedBy).toEqual([{ profile: 'og', shots: null }])

    const still = await env.send('GET', HERO)
    expect(still.status).toBe(200)
    expect(still.headers.get('etag')).toBe('"v1"')
    expect(await (await env.send('GET', `/api/v1/projects/${P}/config`)).text()).toBe(configBefore)
  })

  it('delete counts raw template references regardless of preset kind', async () => {
    const env = await withProject()
    await create(env)
    const config = exampleConfig()
    // favicon 은 템플릿을 쓰지 않는 프리셋이지만, 설정 검증은 이 참조가 가리키는 템플릿이 있는지 본다.
    config.profiles.favicon.template = 'project/hero'
    config.profiles.appstore.shots[1].template = 'project/hero'
    await saveConfig(env, config)

    const res = await env.send('DELETE', HERO, undefined, { 'If-Match': '"v1"' })
    expect(res.status).toBe(409)
    const body = (await res.json()) as ApiError & { usedBy: { profile: string; shots: string[] | null }[] }
    expect(body.error.code).toBe('template_in_use')
    expect(body.usedBy).toEqual([
      { profile: 'appstore', shots: ['list'] },
      { profile: 'favicon', shots: null },
    ])
    expect((await env.send('GET', HERO)).status).toBe(200)
  })

  it('delete fails closed when the stored config cannot be read', async () => {
    const env = await withProject()
    await create(env)
    await rows(
      env.db,
      'INSERT INTO project_configs (org_id, project, version, json, created_at, token_id) SELECT org_id, slug, 99, ?, ?, NULL FROM projects WHERE slug = ?',
      ['{not json', new Date().toISOString(), P],
    )

    const res = await env.send('DELETE', HERO, undefined, { 'If-Match': '"v1"' })
    expect(res.status).toBe(500)
    const still = await env.send('GET', HERO)
    expect(still.status).toBe(200)
    expect(still.headers.get('etag')).toBe('"v1"')
  })

  it('delete unused template then recreate starts at v1', async () => {
    const env = await withProject()
    await create(env)
    expect((await env.send('PUT', HERO, OTHER_TEMPLATE, { 'If-Match': '"v1"' })).status).toBe(200)
    expect((await env.send('DELETE', HERO, undefined, { 'If-Match': '"v2"' })).status).toBe(204)
    expect((await env.send('GET', HERO)).status).toBe(404)
    expect(await (await env.send('GET', `${HERO}/versions`)).json()).toEqual([])
    expect((await env.send('DELETE', HERO, undefined, { 'If-Match': '"v2"' })).status).toBe(404)

    const again = await create(env, OTHER_TEMPLATE)
    expect(again.status).toBe(201)
    expect(await again.json()).toMatchObject({ version: 1 })
  })

  it('template with a non-color literal is 422', async () => {
    const env = await withProject()
    const stops = [
      { offset: 0, color: 'red 0%), url(http://example.com/x' },
      { offset: 1, color: '#000000' },
    ]
    const res = await create(env, { size: [100, 100], layers: [{ type: 'rect', fill: { type: 'linear', angle: 0, stops } }] })
    expect(res.status).toBe(422)
    expect((await errorOf(res)).issues?.map((i) => i.path)).toContain('layers.0.fill.stops.0.color')
    expect((await env.send('GET', HERO)).status).toBe(404)
  })

  it('config with a non-color background is 422', async () => {
    const env = await withProject()
    const config = exampleConfig()
    config.profiles.favicon.background = 'url(http://example.com/x)'
    const res = await env.send('PUT', `/api/v1/projects/${P}/config`, config, { 'If-Match': '"v1"' })
    expect(res.status).toBe(422)
    expect((await errorOf(res)).issues?.map((i) => i.path)).toContain('profiles.favicon.background')
  })

  it('template referencing unknown asset is 422', async () => {
    const env = await withProject()
    const doc = { size: [100, 100], layers: [{ type: 'image', asset: 'a'.repeat(64), x: 0, y: 0, w: 10, h: 10 }] }
    const res = await create(env, doc)
    expect(res.status).toBe(422)
    const error = await errorOf(res)
    expect(error.code).toBe('invalid_template')
    expect(error.issues).toEqual([{ path: 'layers.0.asset', message: expect.any(String) }])
    expect((await env.send('GET', HERO)).status).toBe(404)
  })

  it('usedBy lists shots', async () => {
    const env = await withProject()
    await create(env)
    const config = exampleConfig()
    config.profiles.appstore.shots[1].template = 'project/hero'
    config.profiles.og = { preset: 'web/og', template: 'project/hero', vars: { title: 'x' } }
    await saveConfig(env, config)

    const list = (await (await env.send('GET', `/api/v1/projects/${P}/templates`)).json()) as TemplateInfo[]
    const own = list.find((t) => t.name === 'hero' && !t.builtin)!
    expect(own.version).toBe(1)
    expect(own.usedBy).toEqual([
      { profile: 'appstore', shots: ['list'] },
      { profile: 'og', shots: null },
    ])
    const frame = list.find((t) => t.name === 'appstore-frame' && t.builtin)!
    expect(frame.version).toBe(0)
    expect(frame.usedBy).toEqual([{ profile: 'appstore', shots: ['home'] }])
    expect(list.find((t) => t.name === 'banner-basic')!.usedBy).toEqual([{ profile: 'readme-banner', shots: null }])
  })
})
