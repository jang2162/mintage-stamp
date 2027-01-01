import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { builtinTemplates } from '@mintage/core'
import type { ApiError, ConfigResponse, ConfigSaveResponse, ConfigVersionInfo, OutputInfo } from '@mintage/core'
import { describe, expect, it, vi } from 'vitest'
import { createApp } from '../src/app.ts'
import { BlobStorage } from '../src/blobs.ts'
import { loadConfig } from '../src/config.ts'
import type { Db } from '../src/db.ts'
import { JobQueue } from '../src/worker.ts'
import { rows, serverDb } from './pg.ts'
import { SECRET } from './env.ts'

const FIXTURES = new URL('../../../packages/core/test/fixtures/', import.meta.url)
const exampleConfig = (): Record<string, any> => JSON.parse(readFileSync(new URL('project-config.example.json', FIXTURES), 'utf8'))
const LOGO = new Uint8Array(readFileSync(new URL('images/logo.svg', FIXTURES)))

const ADMIN = 'a'.repeat(32)
const P = 'tote-notes'
const DEFAULT = { locales: ['en'], defaultLocale: 'en', profiles: {} }
const CONFIG = `/api/v1/projects/${P}/config`

type App = ReturnType<typeof createApp>

async function setup() {
  const config = loadConfig({ AUTH_SECRET: SECRET, PUBLIC_URL: 'https://stamp.example.com' })
  const db = await serverDb({ admin: ADMIN })
  const blobs = new BlobStorage(mkdtempSync(join(tmpdir(), 'mintage-config-')))
  // 시작하지 않은 큐: 작업 수를 그대로 셀 수 있다.
  const queue = new JobQueue({ db, blobs, concurrency: 1 })
  const kick = vi.spyOn(queue, 'kick')
  const app = createApp({ config, db, blobs, queue })
  return { app, db, kick }
}

function call(app: App, method: string, path: string, body?: BodyInit, headers: Record<string, string> = {}, token = ADMIN) {
  return app.request(path, { method, body, headers: { Authorization: `Bearer ${token}`, ...headers } })
}

function putConfig(app: App, json: unknown, ifMatch?: string, token = ADMIN) {
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (ifMatch !== undefined) headers['If-Match'] = ifMatch
  return call(app, 'PUT', CONFIG, typeof json === 'string' ? json : JSON.stringify(json), headers, token)
}

function revert(app: App, body: unknown, token = ADMIN) {
  return call(app, 'POST', `${CONFIG}/revert`, JSON.stringify(body), { 'content-type': 'application/json' }, token)
}

async function withProject() {
  const env = await setup()
  expect((await call(env.app, 'PUT', `/api/v1/projects/${P}`)).status).toBe(200)
  return env
}

async function issue(app: App, scope: 'read' | 'push', name: string = scope): Promise<string> {
  const res = await call(app, 'POST', '/api/v1/tokens', JSON.stringify({ name, scope }), { 'content-type': 'application/json' })
  return ((await res.json()) as { token: string }).token
}

const count = async (db: Db, table: string): Promise<number> =>
  ((await rows(db, `SELECT COUNT(*) AS n FROM ${table}`))[0] as { n: number }).n

async function current(app: App): Promise<ConfigResponse> {
  const res = await call(app, 'GET', CONFIG)
  expect(res.status).toBe(200)
  return (await res.json()) as ConfigResponse
}

describe('config', () => {
  it('new project has version 1 default config', async () => {
    const { app, db } = await withProject()
    expect(await current(app)).toEqual({ version: 1, config: DEFAULT })
    expect(await count(db, 'project_configs')).toBe(1)
    // 이미 있는 프로젝트를 다시 만들어도 판이 늘지 않는다.
    expect((await call(app, 'PUT', `/api/v1/projects/${P}`)).status).toBe(200)
    expect(await count(db, 'project_configs')).toBe(1)
  })

  it('get returns etag', async () => {
    const { app } = await withProject()
    const read = await issue(app, 'read')
    const res = await call(app, 'GET', CONFIG, undefined, {}, read)
    expect(res.status).toBe(200)
    expect(res.headers.get('etag')).toBe('"v1"')
    expect(((await res.json()) as ConfigResponse).version).toBe(1)
    expect((await app.request(CONFIG)).status).toBe(401)
    expect((await call(app, 'GET', '/api/v1/projects/nope/config')).status).toBe(404)
  })

  it('put without if-match is 428', async () => {
    const { app, db } = await withProject()
    const res = await putConfig(app, exampleConfig())
    expect(res.status).toBe(428)
    expect(((await res.json()) as ApiError).error.code).toBe('precondition_required')
    expect(await count(db, 'project_configs')).toBe(1)
    expect(await current(app)).toEqual({ version: 1, config: DEFAULT })
  })

  it('stale If-Match is 412 and changes nothing', async () => {
    const { app, db } = await withProject()
    await call(app, 'PUT', `/api/v1/projects/${P}/sources/logo`, LOGO)
    // 판 1 을 받은 두 곳: 먼저 저장한 쪽이 판 2 를 만든다.
    expect((await putConfig(app, exampleConfig(), '"v1"')).status).toBe(200)
    const before = { configs: await count(db, 'project_configs'), jobs: await count(db, 'jobs'), outputs: await count(db, 'outputs') }
    const saved = await current(app)

    const other = exampleConfig()
    delete other.profiles.appstore
    const res = await putConfig(app, other, '"v1"')
    expect(res.status).toBe(412)
    const body = (await res.json()) as ApiError & { version: number }
    expect(body.error.code).toBe('version_conflict')
    expect(body.version).toBe(2)
    expect(res.headers.get('etag')).toBe('"v2"')

    expect(await current(app)).toEqual(saved)
    expect({ configs: await count(db, 'project_configs'), jobs: await count(db, 'jobs'), outputs: await count(db, 'outputs') }).toEqual(
      before,
    )
    // 형식이 틀린 If-Match 도 판이 맞지 않는 것으로 본다.
    expect((await putConfig(app, other, 'v2')).status).toBe(412)
    expect((await putConfig(app, other, '*')).status).toBe(412)
  })

  it('invalid config is 422 and changes nothing', async () => {
    const { app, db, kick } = await withProject()
    const bad = exampleConfig()
    bad.profiles.favicon.preset = 'no-such-preset'
    const res = await putConfig(app, bad, '"v1"')
    expect(res.status).toBe(422)
    const body = (await res.json()) as ApiError
    expect(body.error.code).toBe('invalid_config')
    expect(body.error.issues?.map((i) => i.path)).toContain('profiles.favicon.preset')

    const notJson = await putConfig(app, '{', '"v1"')
    expect(notJson.status).toBe(422)
    expect(((await notJson.json()) as ApiError).error.code).toBe('invalid_config')

    // 레포 몫(out)은 서버 설정에 들어올 수 없다.
    const withOut = exampleConfig()
    withOut.profiles.favicon.out = 'public/'
    expect((await putConfig(app, withOut, '"v1"')).status).toBe(422)

    expect(await count(db, 'project_configs')).toBe(1)
    expect(await count(db, 'jobs')).toBe(0)
    expect(await current(app)).toEqual({ version: 1, config: DEFAULT })
    expect(kick).not.toHaveBeenCalled()
  })

  it('config referencing missing template is 422', async () => {
    const { app, db } = await withProject()
    const cfg = exampleConfig()
    cfg.profiles['readme-banner'].template = 'project/hero'
    const res = await putConfig(app, cfg, '"v1"')
    expect(res.status).toBe(422)
    expect(((await res.json()) as ApiError).error.issues?.map((i) => i.path)).toEqual(['profiles.readme-banner.template'])
    expect(await count(db, 'project_configs')).toBe(1)

    const tmpl = await call(app, 'PUT', `/api/v1/projects/${P}/templates/hero`, JSON.stringify(builtinTemplates['builtin/banner-basic']), {
      'content-type': 'application/json',
      'If-None-Match': '*',
    })
    expect(tmpl.status).toBe(201)
    const saved = await putConfig(app, cfg, '"v1"')
    expect(saved.status).toBe(200)
    expect(((await saved.json()) as ConfigSaveResponse).version).toBe(2)
  })

  it('put bumps version and reconciles', async () => {
    const { app, db, kick } = await withProject()
    await call(app, 'PUT', `/api/v1/projects/${P}/sources/logo`, LOGO)
    kick.mockClear()
    const push = await issue(app, 'push')
    const res = await putConfig(app, exampleConfig(), '"v1"', push)
    expect(res.status).toBe(200)
    expect(res.headers.get('etag')).toBe('"v2"')
    const body = (await res.json()) as ConfigSaveResponse
    expect(body.version).toBe(2)
    expect(body.outputs).toBeGreaterThan(0)
    expect(body.queued).toBeGreaterThan(0)
    expect(body.queued + body.unchanged + body.failed).toBe(body.outputs)
    expect(await count(db, 'jobs')).toBe(body.queued)
    expect(kick).toHaveBeenCalled()
    expect(await current(app)).toEqual({ version: 2, config: exampleConfig() })

    const list = (await (await call(app, 'GET', `/api/v1/projects/${P}/outputs`)).json()) as OutputInfo[]
    expect(list).toHaveLength(body.outputs)
  })

  it('versions list newest first', async () => {
    const { app } = await withProject()
    const ci = await issue(app, 'push', 'ci')
    expect((await putConfig(app, exampleConfig(), '"v1"', ci)).status).toBe(200)
    const smaller = exampleConfig()
    delete smaller.profiles.appstore
    expect((await putConfig(app, smaller, '"v2"')).status).toBe(200)

    const read = await issue(app, 'read')
    const res = await call(app, 'GET', `${CONFIG}/versions`, undefined, {}, read)
    expect(res.status).toBe(200)
    const list = (await res.json()) as ConfigVersionInfo[]
    expect(list.map((v) => v.version)).toEqual([3, 2, 1])
    // 관리자 토큰은 이름이 없다.
    expect(list.map((v) => v.tokenName)).toEqual([null, 'ci', null])
    for (const v of list) expect(Number.isNaN(Date.parse(v.createdAt))).toBe(false)

    const v2 = await call(app, 'GET', `${CONFIG}/versions/2`, undefined, {}, read)
    expect(v2.status).toBe(200)
    expect(v2.headers.get('etag')).toBe('"v2"')
    expect(await v2.json()).toEqual({ version: 2, config: exampleConfig() })
    expect((await call(app, 'GET', `${CONFIG}/versions/9`)).status).toBe(404)
    expect((await call(app, 'GET', `${CONFIG}/versions/abc`)).status).toBe(400)
  })

  it('revert creates a new version with old content', async () => {
    const { app, db } = await withProject()
    await call(app, 'PUT', `/api/v1/projects/${P}/sources/logo`, LOGO)
    const saved = (await (await putConfig(app, exampleConfig(), '"v1"')).json()) as ConfigSaveResponse
    expect(saved.outputs).toBeGreaterThan(0)

    const res = await revert(app, { version: 1, ifMatch: '"v2"' })
    expect(res.status).toBe(200)
    expect(res.headers.get('etag')).toBe('"v3"')
    const body = (await res.json()) as ConfigSaveResponse
    expect(body).toMatchObject({ version: 3, outputs: 0, removed: saved.outputs })
    expect(await current(app)).toEqual({ version: 3, config: DEFAULT })
    expect(await count(db, 'outputs')).toBe(0)
    // 이력은 지우지 않는다.
    expect(await (await call(app, 'GET', `${CONFIG}/versions/2`)).json()).toEqual({ version: 2, config: exampleConfig() })

    expect((await revert(app, { version: 9, ifMatch: '"v3"' })).status).toBe(404)
    expect((await revert(app, { version: 'one', ifMatch: '"v3"' })).status).toBe(400)
    expect(await count(db, 'project_configs')).toBe(3)
  })

  it('revert with stale ifMatch is 412', async () => {
    const { app, db } = await withProject()
    expect((await putConfig(app, exampleConfig(), '"v1"')).status).toBe(200)
    const jobs = await count(db, 'jobs')

    const stale = await revert(app, { version: 1, ifMatch: '"v1"' })
    expect(stale.status).toBe(412)
    const body = (await stale.json()) as ApiError & { version: number }
    expect(body.error.code).toBe('version_conflict')
    expect(body.version).toBe(2)

    const missing = await revert(app, { version: 1 })
    expect(missing.status).toBe(428)
    expect(((await missing.json()) as ApiError).error.code).toBe('precondition_required')

    expect(await count(db, 'project_configs')).toBe(2)
    expect(await count(db, 'jobs')).toBe(jobs)
    expect(await current(app)).toEqual({ version: 2, config: exampleConfig() })
  })

  it('read token cannot put config', async () => {
    const { app, db } = await withProject()
    const read = await issue(app, 'read')
    expect((await putConfig(app, exampleConfig(), '"v1"', read)).status).toBe(403)
    expect((await revert(app, { version: 1, ifMatch: '"v1"' }, read)).status).toBe(403)
    expect(await count(db, 'project_configs')).toBe(1)
  })

  it('manifest routes are gone', async () => {
    const { app } = await withProject()
    expect((await call(app, 'GET', `/api/v1/projects/${P}/manifest`)).status).toBe(404)
    const put = await call(app, 'PUT', `/api/v1/projects/${P}/manifest`, JSON.stringify(exampleConfig()), {
      'content-type': 'application/json',
    })
    expect(put.status).toBe(404)
    expect(((await put.json()) as ApiError).error.code).toBe('not_found')
  })
})
