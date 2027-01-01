import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { builtinTemplates, canonicalJson } from '@mintage/core'
import type { TokenInfo } from '@mintage/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../src/app.ts'
import { BlobStorage } from '../src/blobs.ts'
import { loadConfig } from '../src/config.ts'
import { JobQueue } from '../src/worker.ts'
import { rows, serverDb } from './pg.ts'
import { SECRET } from './env.ts'

const FIXTURES = new URL('../../../packages/core/test/fixtures/', import.meta.url)
const fixture = (path: string): Uint8Array<ArrayBuffer> => new Uint8Array(readFileSync(new URL(path, FIXTURES)))

const ADMIN = 'a'.repeat(32)
const A = 'proj-a'
const B = 'proj-b'
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')

async function setup() {
  const config = loadConfig({ AUTH_SECRET: SECRET, PUBLIC_URL: 'https://stamp.example.com' })
  const db = await serverDb({ admin: ADMIN })
  const blobs = new BlobStorage(mkdtempSync(join(tmpdir(), 'mintage-tokens-')))
  const queue = new JobQueue({
    db,
    blobs,
    concurrency: 1,
    generate: async () => [{ name: 'out.png', bytes: new TextEncoder().encode('generated'), contentType: 'image/png' }],
  })
  const app = createApp({ config, db, blobs, queue })
  const req = (token: string, method: string, path: string, body?: BodyInit, headers: Record<string, string> = {}) =>
    app.request(path, { method, body, headers: { Authorization: `Bearer ${token}`, ...headers } })
  const json = (token: string, method: string, path: string, body: unknown, headers: Record<string, string> = {}) =>
    req(token, method, path, JSON.stringify(body), { 'content-type': 'application/json', ...headers })
  const issue = async (scope: 'read' | 'push', project?: string) => {
    const res = await json(ADMIN, 'POST', '/api/v1/tokens', { name: `t-${scope}-${project ?? 'all'}`, scope, project })
    expect(res.status).toBe(201)
    return (await res.json()) as { id: string; name: string; scope: string; project: string | null; token: string }
  }
  return { app, db, blobs, queue, req, json, issue }
}

type Env = Awaited<ReturnType<typeof setup>>

async function withProjects(env: Env) {
  for (const p of [A, B]) expect((await env.req(ADMIN, 'PUT', `/api/v1/projects/${p}`)).status).toBe(200)
}

afterEach(() => {
  vi.useRealTimers()
})

describe('project-scoped tokens', () => {
  it('project token cannot reach other project', async () => {
    const env = await setup()
    await withProjects(env)
    const t = (await env.issue('push', A)).token
    expect((await env.req(t, 'GET', `/api/v1/projects/${A}/sources`)).status).toBe(200)
    expect((await env.req(t, 'GET', `/api/v1/projects/${A}/config`)).status).toBe(200)
    for (const [method, path] of [
      ['GET', `/api/v1/projects/${B}/sources`],
      ['GET', `/api/v1/projects/${B}/config`],
      ['GET', `/api/v1/projects/${B}/outputs`],
      ['GET', `/api/v1/projects/${B}/jobs`],
      ['PUT', `/api/v1/projects/${B}/sources/logo`],
      ['PUT', `/api/v1/projects/${B}/templates/x`],
      ['DELETE', `/api/v1/projects/${B}/templates/x`],
      ['PUT', `/api/v1/projects/${B}/assets`],
      ['GET', `/api/v1/projects/${B}/assets`],
    ] as const) {
      const res = await env.req(t, method, path)
      expect(res.status, `${method} ${path}`).toBe(403)
      expect(await res.json()).toMatchObject({ error: { code: 'forbidden_project' } })
    }
  })

  it('project token can read presets', async () => {
    const env = await setup()
    await withProjects(env)
    const t = (await env.issue('read', A)).token
    expect((await env.req(t, 'GET', '/api/v1/presets')).status).toBe(200)
    expect((await env.req(t, 'GET', `/api/v1/presets/${encodeURIComponent('github/social-preview')}`)).status).toBe(200)
    expect((await env.req(t, 'GET', '/api/v1/presets/custom/nope')).status).toBe(404)
  })

  it('project token cannot write presets/fonts/tokens', async () => {
    const env = await setup()
    await withProjects(env)
    const t = (await env.issue('push', A)).token
    const cases: [string, string][] = [
      ['PUT', '/api/v1/presets/custom/x'],
      ['DELETE', '/api/v1/presets/custom/x'],
      ['PUT', '/api/v1/fonts/x'],
      ['POST', '/api/v1/tokens'],
      ['GET', '/api/v1/tokens'],
      ['DELETE', '/api/v1/tokens/x'],
      ['GET', `/api/v1/blobs/${'0'.repeat(64)}`],
    ]
    for (const [method, path] of cases) {
      const res = await env.req(t, method, path)
      // 범위(push < admin)보다 프로젝트가 먼저 걸린다.
      expect(res.status, `${method} ${path}`).toBe(403)
      expect(await res.json(), `${method} ${path}`).toMatchObject({ error: { code: 'forbidden_project' } })
    }
  })

  it('all-projects push token can create project', async () => {
    const env = await setup()
    const t = (await env.issue('push')).token
    const res = await env.req(t, 'PUT', '/api/v1/projects/new-one')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ slug: 'new-one' })
  })

  it('project token cannot create project', async () => {
    const env = await setup()
    await withProjects(env)
    const t = (await env.issue('push', A)).token
    for (const p of [A, 'new-one']) {
      const res = await env.req(t, 'PUT', `/api/v1/projects/${p}`)
      expect(res.status, p).toBe(403)
      expect(await res.json()).toMatchObject({ error: { code: 'forbidden_project' } })
    }
  })

  it('issue token for missing project is 404', async () => {
    const env = await setup()
    const res = await env.json(ADMIN, 'POST', '/api/v1/tokens', { name: 'x', scope: 'read', project: 'nope' })
    expect(res.status).toBe(404)
    expect(await res.json()).toMatchObject({ error: { code: 'not_found' } })
    expect((await rows(env.db, 'SELECT COUNT(*) AS n FROM tokens'))[0]).toEqual({ n: 0 })
    const bad = await env.json(ADMIN, 'POST', '/api/v1/tokens', { name: 'x', scope: 'read', project: 'Bad Slug' })
    expect(bad.status).toBe(400)
  })

  it('issued token response carries project', async () => {
    const env = await setup()
    await withProjects(env)
    expect(await env.issue('read', A)).toMatchObject({ scope: 'read', project: A })
    expect(await env.issue('push')).toMatchObject({ scope: 'push', project: null })
  })

  it('tokens list hides secrets and shows project', async () => {
    const env = await setup()
    await withProjects(env)
    const a = await env.issue('read', A)
    const all = await env.issue('push')
    const res = await env.req(ADMIN, 'GET', '/api/v1/tokens')
    expect(res.status).toBe(200)
    const text = await res.text()
    expect(text).not.toContain(a.token)
    expect(text).not.toContain(all.token)
    expect(text).not.toMatch(/hash/)
    const list = JSON.parse(text) as TokenInfo[]
    // 첫 줄은 이 요청을 보낸 이전 관리자 토큰이다.
    expect(list.map((t) => t.id)).toEqual(['previous-admin-token', a.id, all.id])
    const byId = Object.fromEntries(list.map((t) => [t.id, t]))
    expect(byId[a.id]).toEqual({
      id: a.id,
      name: a.name,
      scope: 'read',
      project: A,
      createdAt: expect.any(String),
      lastUsedAt: null,
      expiresAt: null,
    })
    expect(byId[all.id]).toMatchObject({ scope: 'push', project: null, lastUsedAt: null })
    expect(Object.keys(byId[a.id]!).sort()).toEqual(['createdAt', 'expiresAt', 'id', 'lastUsedAt', 'name', 'project', 'scope'])
    // 모든 프로젝트 push 토큰도 목록은 못 본다(admin 범위).
    expect((await env.req(all.token, 'GET', '/api/v1/tokens')).status).toBe(403)
  })

  it('last_used_at updates once per minute', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-04T10:00:05.000Z'))
    const env = await setup()
    await withProjects(env)
    const t = await env.issue('read', A)
    const lastUsed = async () =>
      ((await rows(env.db, 'SELECT last_used_at AS v FROM tokens WHERE id = ?', [t.id]))[0] as { v: string | null }).v
    expect(await lastUsed()).toBeNull()

    expect((await env.req(t.token, 'GET', '/api/v1/presets')).status).toBe(200)
    expect(await lastUsed()).toBe('2026-12-04T10:00:05.000Z')

    vi.setSystemTime(new Date('2026-12-04T10:00:59.000Z'))
    expect((await env.req(t.token, 'GET', `/api/v1/projects/${A}/sources`)).status).toBe(200)
    expect(await lastUsed()).toBe('2026-12-04T10:00:05.000Z')

    vi.setSystemTime(new Date('2026-12-04T10:01:00.000Z'))
    expect((await env.req(t.token, 'GET', `/api/v1/projects/${A}/sources`)).status).toBe(200)
    expect(await lastUsed()).toBe('2026-12-04T10:01:00.000Z')

    // 거부된 요청은 사용으로 세지 않는다.
    vi.setSystemTime(new Date('2026-12-04T10:05:00.000Z'))
    expect((await env.req(t.token, 'GET', `/api/v1/projects/${B}/sources`)).status).toBe(403)
    expect(await lastUsed()).toBe('2026-12-04T10:01:00.000Z')
  })
})

describe('blob routes', () => {
  async function seeded() {
    const env = await setup()
    await withProjects(env)
    const logo = fixture('images/logo.png')
    const wide = fixture('images/wide.png')
    expect((await env.req(ADMIN, 'PUT', `/api/v1/projects/${A}/sources/logo`, logo)).status).toBe(201)
    expect((await env.req(ADMIN, 'PUT', `/api/v1/projects/${B}/sources/logo`, wide)).status).toBe(201)
    const template = builtinTemplates['builtin/banner-basic']
    const tpl = await env.json(ADMIN, 'PUT', `/api/v1/projects/${A}/templates/card`, template, { 'If-None-Match': '*' })
    expect(tpl.status, await tpl.clone().text()).toBe(201)
    const tplHash = sha(new TextEncoder().encode(canonicalJson(template)))
    return { env, aSource: sha(logo), bSource: sha(wide), tplHash }
  }

  it('project blob route hides foreign hash', async () => {
    const { env, aSource, bSource, tplHash } = await seeded()
    const t = (await env.issue('read', A)).token
    const own = await env.req(t, 'GET', `/api/v1/projects/${A}/blobs/${aSource}`)
    expect(own.status).toBe(200)
    expect(sha(new Uint8Array(await own.arrayBuffer()))).toBe(aSource)
    expect(own.headers.get('cache-control')).toBe('private, max-age=31536000, immutable')
    expect((await env.req(t, 'GET', `/api/v1/projects/${A}/blobs/${tplHash}`)).status).toBe(200)

    // 남의 원본 해시는 있어도 404 다.
    const foreign = await env.req(t, 'GET', `/api/v1/projects/${A}/blobs/${bSource}`)
    expect(foreign.status).toBe(404)
    expect(await foreign.json()).toMatchObject({ error: { code: 'not_found' } })
    // 모든 프로젝트 토큰이라도 프로젝트 경로는 그 프로젝트의 것만 낸다.
    expect((await env.req(ADMIN, 'GET', `/api/v1/projects/${A}/blobs/${bSource}`)).status).toBe(404)
    expect((await env.req(ADMIN, 'GET', `/api/v1/projects/${B}/blobs/${bSource}`)).status).toBe(200)
    expect((await env.req(t, 'GET', `/api/v1/projects/${B}/blobs/${bSource}`)).status).toBe(403)
  })

  it('project blob route serves output files', async () => {
    const { env } = await seeded()
    const cfg = {
      locales: ['en'],
      defaultLocale: 'en',
      profiles: { favicon: { preset: 'favicon', sources: { icon: 'logo' } } },
    }
    const saved = await env.json(ADMIN, 'PUT', `/api/v1/projects/${A}/config`, cfg, { 'If-Match': '"v1"' })
    expect(saved.status, await saved.clone().text()).toBe(200)
    await env.queue.start()
    await env.queue.drain()
    await env.queue.stop()
    const t = (await env.issue('read', A)).token
    const outs = (await (await env.req(t, 'GET', `/api/v1/projects/${A}/outputs`)).json()) as { files: { hash: string }[] }[]
    const file = outs.flatMap((o) => o.files)[0]!
    expect((await env.req(t, 'GET', `/api/v1/projects/${A}/blobs/${file.hash}`)).status).toBe(200)
    expect((await env.req(ADMIN, 'GET', `/api/v1/projects/${B}/blobs/${file.hash}`)).status).toBe(404)
  })

  it('global blob route needs all-projects token', async () => {
    const { env, aSource } = await seeded()
    const scoped = (await env.issue('read', A)).token
    const all = (await env.issue('read')).token
    const denied = await env.req(scoped, 'GET', `/api/v1/blobs/${aSource}`)
    expect(denied.status).toBe(403)
    expect(await denied.json()).toMatchObject({ error: { code: 'forbidden_project' } })
    const ok = await env.req(all, 'GET', `/api/v1/blobs/${aSource}`)
    expect(ok.status).toBe(200)
    expect(ok.headers.get('cache-control')).toBe('private, max-age=31536000, immutable')
  })
})
