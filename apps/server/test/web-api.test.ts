import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { builtinTemplates, canonicalJson } from '@mintage/core'
import type {
  ApiError,
  FontInfo,
  ManifestPushResponse,
  ProjectDetail,
  ProjectSummary,
  SourceVersionInfo,
  TemplateInfo,
} from '@mintage/core'
import { DEFAULT_ORG_ID } from '@sillplate/config'
import { describe, expect, it } from 'vitest'
import { createApp } from '../src/app.ts'
import { BlobStorage } from '../src/blobs.ts'
import { loadConfig } from '../src/config.ts'
import * as fontsRepoTx from '../src/repo/fonts.ts'
import * as outputsTx from '../src/repo/outputs.ts'
import { JobQueue } from '../src/worker.ts'
import { onDb, rows, serverDb } from './pg.ts'
import { SECRET } from './env.ts'
const fontsRepo = onDb(fontsRepoTx)
const outputs = onDb(outputsTx)

const FIXTURES = new URL('../../../packages/core/test/fixtures/', import.meta.url)
const fixture = (path: string): Uint8Array<ArrayBuffer> => new Uint8Array(readFileSync(new URL(path, FIXTURES)))
const exampleConfig = (): Record<string, any> => JSON.parse(readFileSync(new URL('project-config.example.json', FIXTURES), 'utf8'))

const ADMIN = 'a'.repeat(32)
const P = 'tote-notes'
const OTHER = 'aaa-other'
const PNG = fixture('images/logo.png')
const WIDE = fixture('images/wide.png')
const SCREEN = fixture('images/screen-portrait.png')
const SVG = fixture('images/logo.svg')
const GENERATED = new TextEncoder().encode('generated-bytes')
const TEMPLATE = JSON.parse(readFileSync(new URL('../../../packages/core/src/template/builtin/og-basic.json', import.meta.url), 'utf8'))

async function setup() {
  const config = loadConfig({ AUTH_SECRET: SECRET, PUBLIC_URL: 'https://stamp.example.com' })
  const db = await serverDb({ admin: ADMIN })
  const blobs = new BlobStorage(mkdtempSync(join(tmpdir(), 'mintage-web-api-')))
  const queue = new JobQueue({
    db,
    blobs,
    concurrency: 2,
    generate: async () => [{ name: 'out.png', bytes: GENERATED, contentType: 'image/png' }],
  })
  const app = createApp({ config, db, blobs, queue })
  const send = (method: string, path: string, opts: { token?: string; body?: BodyInit; headers?: Record<string, string> } = {}) =>
    app.request(path, {
      method,
      body: opts.body,
      headers: { Authorization: `Bearer ${opts.token ?? ADMIN}`, ...opts.headers },
    })
  const get = (path: string, token?: string) => send('GET', path, { token })
  const json = (method: string, path: string, body: unknown, token?: string) =>
    send(method, path, { token, body: JSON.stringify(body), headers: { 'content-type': 'application/json' } })
  const issue = async (scope: 'read' | 'push', project?: string): Promise<string> => {
    const res = await json('POST', '/api/v1/tokens', { name: `${scope}-${project ?? 'all'}`, scope, project })
    expect(res.status).toBe(201)
    return ((await res.json()) as { token: string }).token
  }
  const createTemplate = (name: string, doc: unknown) =>
    send('PUT', `/api/v1/projects/${P}/templates/${name}`, {
      body: JSON.stringify(doc),
      headers: { 'content-type': 'application/json', 'If-None-Match': '*' },
    })
  return { app, db, blobs, queue, send, get, json, issue, createTemplate }
}

/** P 에 예시 설정(판 2)과 logo 원본을 넣고, OTHER 는 빈 프로젝트로 둔다. */
async function withProjects() {
  const env = await setup()
  expect((await env.send('PUT', `/api/v1/projects/${P}`)).status).toBe(200)
  expect((await env.send('PUT', `/api/v1/projects/${OTHER}`)).status).toBe(200)
  const saved = await env.send('PUT', `/api/v1/projects/${P}/config`, {
    body: JSON.stringify(exampleConfig()),
    headers: { 'content-type': 'application/json', 'If-Match': '"v1"' },
  })
  expect(saved.status).toBe(200)
  expect((await env.send('PUT', `/api/v1/projects/${P}/sources/logo`, { body: PNG })).status).toBe(201)
  return env
}

const count = async (env: Awaited<ReturnType<typeof setup>>, table: string, project: string): Promise<number> =>
  ((await rows(env.db, `SELECT COUNT(*) AS n FROM ${table} WHERE project = ?`, [project]))[0] as { n: number }).n

describe('projects', () => {
  it('projects list summarises outputs', async () => {
    const env = await withProjects()
    await env.queue.start()
    await env.queue.drain()
    await env.queue.stop()

    const res = await env.get('/api/v1/projects')
    expect(res.status).toBe(200)
    const list = (await res.json()) as ProjectSummary[]
    expect(list.map((p) => p.name)).toEqual([OTHER, P])

    const rows = await outputs.list(env.db, P)
    const by = (s: string) => rows.filter((o) => o.status === s).length
    const p = list[1]!
    expect(p.configVersion).toBe(2)
    expect(p.outputs).toEqual({ done: by('done'), pending: by('pending'), failed: by('failed') })
    expect(p.outputs.done).toBeGreaterThan(0)
    expect(p.outputs.failed).toBeGreaterThan(0)
    expect(p.sourceSlots).toBe(1)
    const latest = rows
      .map((o) => o.updatedAt)
      .sort()
      .at(-1)!
    expect(p.updatedAt >= latest).toBe(true)

    const empty = list[0]!
    expect(empty).toMatchObject({ name: OTHER, configVersion: 1, outputs: { done: 0, pending: 0, failed: 0 }, sourceSlots: 0 })
    expect(typeof empty.updatedAt).toBe('string')
  })

  it('project token cannot list projects', async () => {
    const env = await withProjects()
    const own = await env.issue('read', P)
    const res = await env.get('/api/v1/projects', own)
    expect(res.status).toBe(403)
    expect(((await res.json()) as ApiError).error.code).toBe('forbidden_project')
    expect((await env.get('/api/v1/projects', await env.issue('read'))).status).toBe(200)
  })

  it('project detail has recent jobs', async () => {
    const env = await withProjects()
    // 원본을 여러 번 바꿔 작업이 10개를 넘게 한다. 앞선 작업은 다시 넣으면서 superseded 로 닫힌다.
    for (const body of [WIDE, SCREEN, SVG, PNG, WIDE]) {
      expect((await env.send('PUT', `/api/v1/projects/${P}/sources/logo`, { body })).status).toBe(201)
    }
    const jobs = (await rows(
      env.db,
      'SELECT output_id, status, error, COALESCE(finished_at, started_at, created_at) AS at FROM jobs WHERE project = ? ORDER BY id DESC',
      [P],
    )) as { output_id: string; status: string; error: string | null; at: string }[]
    expect(jobs.length).toBeGreaterThan(10)

    const res = await env.get(`/api/v1/projects/${P}`, await env.issue('read', P))
    expect(res.status).toBe(200)
    const detail = (await res.json()) as ProjectDetail
    expect(detail.name).toBe(P)
    expect(detail.configVersion).toBe(2)
    expect(detail.sourceSlots).toBe(1)
    expect(detail.recentJobs).toEqual(
      jobs.slice(0, 10).map((j) => ({ outputId: j.output_id, status: j.status, error: j.error, updatedAt: j.at })),
    )
    expect(new Set(detail.recentJobs.map((j) => j.status))).toEqual(new Set(['queued', 'superseded']))

    expect((await env.get(`/api/v1/projects/${P}`, await env.issue('read', OTHER))).status).toBe(403)
    expect((await env.get('/api/v1/projects/nope')).status).toBe(404)
  })

  it('delete project with wrong confirm is 400 and deletes nothing', async () => {
    const env = await withProjects()
    for (const body of [{ confirm: OTHER }, {}, { confirm: P.toUpperCase() }]) {
      const res = await env.json('DELETE', `/api/v1/projects/${P}`, body)
      expect(res.status).toBe(400)
      expect(((await res.json()) as ApiError).error.code).toBe('confirm_mismatch')
    }
    const noBody = await env.send('DELETE', `/api/v1/projects/${P}`)
    expect(noBody.status).toBe(400)
    expect(await count(env, 'sources', P)).toBe(1)
    expect(await count(env, 'project_configs', P)).toBe(2)
    expect(await count(env, 'outputs', P)).toBeGreaterThan(0)
    expect((await env.get(`/api/v1/projects/${P}`)).status).toBe(200)
  })

  it('delete project removes rows and bound tokens but keeps blobs', async () => {
    const env = await withProjects()
    expect((await env.createTemplate('hero', TEMPLATE)).status).toBe(201)
    expect((await env.send('PUT', `/api/v1/projects/${P}/assets`, { body: PNG })).status).toBe(201)
    const bound = await env.issue('push', P)
    const all = await env.issue('push')
    const otherToken = await env.issue('read', OTHER)
    const logoHash = ((await rows(env.db, 'SELECT hash FROM sources WHERE project = ?', [P]))[0] as { hash: string }).hash

    // 프로젝트 토큰과 admin 이 아닌 모든 프로젝트 토큰은 지우지 못한다.
    const byBound = await env.json('DELETE', `/api/v1/projects/${P}`, { confirm: P }, bound)
    expect(byBound.status).toBe(403)
    expect(((await byBound.json()) as ApiError).error.code).toBe('forbidden_project')
    expect((await env.json('DELETE', `/api/v1/projects/${P}`, { confirm: P }, all)).status).toBe(403)

    const res = await env.json('DELETE', `/api/v1/projects/${P}`, { confirm: P })
    expect(res.status).toBe(204)
    for (const table of ['project_configs', 'sources', 'outputs', 'jobs', 'template_versions', 'assets', 'tokens'])
      expect(await count(env, table, P)).toBe(0)
    expect((await rows(env.db, 'SELECT 1 FROM projects WHERE slug = ?', [P]))[0]).toBeUndefined()
    expect(env.blobs.forOrg(DEFAULT_ORG_ID).has(logoHash)).toBe(true)

    expect((await env.get(`/api/v1/projects/${P}/sources`, bound)).status).toBe(401)
    expect((await env.get(`/api/v1/projects/${OTHER}`, otherToken)).status).toBe(200)
    expect((await env.get('/api/v1/projects', await env.issue('read'))).status).toBe(200)
    expect((await env.get(`/api/v1/projects/${P}`)).status).toBe(404)
    expect((await env.json('DELETE', `/api/v1/projects/${P}`, { confirm: P })).status).toBe(404)
    // 같은 이름으로 다시 만들 수 있다.
    expect((await env.send('PUT', `/api/v1/projects/${P}`)).status).toBe(200)
  })
})

describe('sources', () => {
  it('source versions newest first with size', async () => {
    const env = await withProjects()
    expect((await env.send('PUT', `/api/v1/projects/${P}/sources/logo?locale=ko`, { body: WIDE })).status).toBe(201)
    expect((await env.send('PUT', `/api/v1/projects/${P}/sources/logo`, { body: SCREEN })).status).toBe(201)

    const res = await env.get(`/api/v1/projects/${P}/sources/logo/versions`, await env.issue('read', P))
    expect(res.status).toBe(200)
    const list = (await res.json()) as SourceVersionInfo[]
    expect(list.map((v) => [v.locale, v.version, v.size])).toEqual([
      ['*', 2, SCREEN.byteLength],
      ['ko', 1, WIDE.byteLength],
      ['*', 1, PNG.byteLength],
    ])
    expect(list[0]).toMatchObject({ contentType: 'image/png' })
    expect(Object.keys(list[0]!).sort()).toEqual(['contentType', 'hash', 'locale', 'size', 'updatedAt', 'version'])

    const none = await env.get(`/api/v1/projects/${P}/sources/screen-home/versions`)
    expect(none.status).toBe(200)
    expect(await none.json()).toEqual([])
    expect((await env.get(`/api/v1/projects/${P}/sources/Bad!/versions`)).status).toBe(400)
  })

  it('delete source slot requeues and fails dependents', async () => {
    const env = await withProjects()
    expect((await env.send('PUT', `/api/v1/projects/${P}/sources/logo?locale=ko`, { body: WIDE })).status).toBe(201)
    expect((await env.send('PUT', `/api/v1/projects/${P}/sources/screen-home`, { body: SCREEN })).status).toBe(201)
    const favicons = async () => (await outputs.list(env.db, P)).filter((o) => o.id.startsWith('favicon/'))
    expect((await favicons()).every((o) => o.status === 'pending')).toBe(true)
    const okBefore = new Set((await outputs.list(env.db, P)).filter((o) => o.status !== 'failed').map((o) => o.id))

    const token = await env.issue('push', P)
    expect((await env.send('DELETE', `/api/v1/projects/${P}/sources/logo`, { token: await env.issue('read', P) })).status).toBe(403)
    const res = await env.send('DELETE', `/api/v1/projects/${P}/sources/logo`, { token })
    expect(res.status).toBe(200)
    const counts = (await res.json()) as ManifestPushResponse
    const after = await outputs.list(env.db, P)
    expect(counts.failed).toBe(after.filter((o) => o.status === 'failed').length)
    expect(counts.outputs).toBe(after.length)
    // logo 를 쓰던 산출물(favicon 전부 포함)이 새로 실패하고, 그 원인은 원본 없음이다.
    const newlyFailed = after.filter((o) => o.status === 'failed' && okBefore.has(o.id))
    expect(newlyFailed.map((o) => o.id)).toEqual(expect.arrayContaining((await favicons()).map((o) => o.id)))
    expect((await favicons()).length).toBeGreaterThan(0)
    for (const o of newlyFailed) expect(o.error).toContain('logo 원본이 없습니다')
    // screen-home 만 쓰는 산출물은 그대로다.
    expect(after.some((o) => o.status === 'pending')).toBe(true)
    // 실패한 산출물의 대기 작업은 닫힌다.
    const queued = (
      await rows(env.db, `SELECT COUNT(*) AS n FROM jobs WHERE project = ? AND output_id LIKE 'favicon/%' AND status = 'queued'`, [P])
    )[0] as { n: number }
    expect(queued.n).toBe(0)
    expect(await count(env, 'sources', P)).toBe(1)
    expect((await env.get(`/api/v1/projects/${P}/sources/logo/versions`)).status).toBe(200)

    const missing = await env.send('DELETE', `/api/v1/projects/${P}/sources/logo`, { token })
    expect(missing.status).toBe(404)
    expect(((await missing.json()) as ApiError).error.code).toBe('not_found')
  })
})

describe('templates', () => {
  it('templates list includes builtin and usedBy', async () => {
    const env = await withProjects()
    expect((await env.createTemplate('hero', TEMPLATE)).status).toBe(201)
    const res = await env.get(`/api/v1/projects/${P}/templates`, await env.issue('read', P))
    expect(res.status).toBe(200)
    const list = (await res.json()) as TemplateInfo[]
    expect(list.map((t) => [t.name, t.builtin])).toEqual([
      ['appstore-frame', true],
      ['banner-basic', true],
      ['og-basic', true],
      ['hero', false],
    ])
    const byName = (name: string, builtin: boolean) => list.find((t) => t.name === name && t.builtin === builtin)!
    expect(byName('banner-basic', true)).toEqual({
      name: 'banner-basic',
      builtin: true,
      size: [1200, 300],
      updatedAt: null,
      version: 0,
      usedBy: [{ profile: 'readme-banner', shots: null }],
    })
    expect(byName('appstore-frame', true).usedBy).toEqual([{ profile: 'appstore', shots: ['home', 'list'] }])
    expect(byName('og-basic', true).usedBy).toEqual([])
    const hero = byName('hero', false)
    expect(hero.size).toEqual([1200, 630])
    expect(typeof hero.updatedAt).toBe('string')
    expect(hero.version).toBe(1)
    expect(hero.usedBy).toEqual([])

    // 설정이 project/hero 를 가리키면 usedBy 에 그 프로필이 든다.
    const config = exampleConfig()
    config.profiles['og'] = { preset: 'web/og', template: 'project/hero', vars: { title: 'x' } }
    const saved = await env.send('PUT', `/api/v1/projects/${P}/config`, {
      body: JSON.stringify(config),
      headers: { 'content-type': 'application/json', 'If-Match': '"v2"' },
    })
    expect(saved.status).toBe(200)
    const after = (await (await env.get(`/api/v1/projects/${P}/templates`)).json()) as TemplateInfo[]
    expect(after.find((t) => t.name === 'hero')!.usedBy).toEqual([{ profile: 'og', shots: null }])
  })

  it('get project template json', async () => {
    const env = await withProjects()
    expect((await env.createTemplate('hero', TEMPLATE)).status).toBe(201)
    const res = await env.get(`/api/v1/projects/${P}/templates/hero`, await env.issue('read', P))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toMatch(/^application\/json/)
    expect(canonicalJson(await res.json())).toBe(canonicalJson(TEMPLATE))
    expect((await env.get(`/api/v1/projects/${P}/templates/nope`)).status).toBe(404)
    expect((await env.get(`/api/v1/projects/${P}/templates/hero`, await env.issue('read', OTHER))).status).toBe(403)
  })

  it('get builtin template', async () => {
    const env = await withProjects()
    const res = await env.get('/api/v1/templates/builtin/banner-basic', await env.issue('read', OTHER))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(JSON.parse(JSON.stringify(builtinTemplates['builtin/banner-basic'])))
    expect((await env.get('/api/v1/templates/builtin/nope')).status).toBe(404)
  })
})

describe('fonts', () => {
  it('fonts list', async () => {
    const env = await withProjects()
    await fontsRepo.put(env.db, { name: 'Inter', weight: 700, style: 'normal', hash: 'b'.repeat(64) })
    await fontsRepo.put(env.db, { name: 'Inter', weight: 400, style: 'italic', hash: 'c'.repeat(64) })
    const res = await env.get('/api/v1/fonts', await env.issue('read', P))
    expect(res.status).toBe(200)
    const list = (await res.json()) as FontInfo[]
    const bundled = list.filter((f) => f.builtin)
    expect(bundled.length).toBeGreaterThan(0)
    expect(bundled.every((f) => f.name === 'Pretendard' && f.style === 'normal')).toBe(true)
    expect(bundled.map((f) => f.weight)).toContain(700)
    expect(list.slice(bundled.length)).toEqual([
      { name: 'Inter', weight: 400, style: 'italic', hash: 'c'.repeat(64), builtin: false },
      { name: 'Inter', weight: 700, style: 'normal', hash: 'b'.repeat(64), builtin: false },
    ])
  })
})
