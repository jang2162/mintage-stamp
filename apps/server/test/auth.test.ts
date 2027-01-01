import { describe, expect, it } from 'vitest'
import { createApp } from '../src/app.ts'
import { bareApp } from './bare-app.ts'
import { scopeAllows, requireScope } from '../src/auth.ts'
import { BlobStorage } from '../src/blobs.ts'
import { loadConfig } from '../src/config.ts'
import { inDefaultOrg } from '../src/http/org.ts'
import { rows as sqlRows, serverDb } from './pg.ts'
import { SECRET } from './env.ts'

const ADMIN = 'a'.repeat(32)

async function setup() {
  const config = loadConfig({ AUTH_SECRET: SECRET, PUBLIC_URL: 'https://stamp.example.com' })
  const db = await serverDb({ admin: ADMIN })
  const app = bareApp(config, db)
  // 시험 전용 라우트. 조직 확인을 거친 라우트처럼 기본 조직을 넣는다.
  app.use(
    '/t/*',
    inDefaultOrg((id) => ({ ...db.tenant(id), blobs: new BlobStorage('/nonexistent').forOrg(id) })),
  )
  app.get('/t/read', requireScope('read', 'global-read'), (c) => c.json({ ok: true }))
  app.put('/t/source', requireScope('push', 'global-read'), (c) => c.json({ ok: true }))
  app.put('/t/font', requireScope('admin', 'global-write'), (c) => c.json({ ok: true }))
  app.get('/t/p/:p', requireScope('read', 'project'), (c) => c.json({ project: c.get('tokenProject') }))
  app.put('/t/p/:p', requireScope('push', 'project'), (c) => c.json({ ok: true }))
  app.put('/t/global', requireScope('push', 'global-write'), (c) => c.json({ ok: true }))
  return { app, db }
}

const call = (app: Awaited<ReturnType<typeof setup>>['app'], method: string, path: string, token?: string) =>
  app.request(path, { method, headers: token === undefined ? {} : { Authorization: `Bearer ${token}` } })

async function issue(app: Awaited<ReturnType<typeof setup>>['app'], scope: 'read' | 'push', project?: string) {
  if (project) await app.request(`/api/v1/projects/${project}`, { method: 'PUT', headers: { Authorization: `Bearer ${ADMIN}` } })
  const res = await app.request('/api/v1/tokens', {
    method: 'POST',
    headers: { Authorization: `Bearer ${ADMIN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ name: 't', scope, project }),
  })
  expect(res.status).toBe(201)
  return (await res.json()) as { id: string; name: string; scope: string; token: string }
}

describe('scope matrix', () => {
  it('scopeAllows is admin ⊃ push ⊃ read', async () => {
    expect(scopeAllows('admin', 'read')).toBe(true)
    expect(scopeAllows('push', 'read')).toBe(true)
    expect(scopeAllows('read', 'push')).toBe(false)
    expect(scopeAllows('push', 'admin')).toBe(false)
  })

  it('status per token × route', async () => {
    const { app } = await setup()
    const read = (await issue(app, 'read')).token
    const push = (await issue(app, 'push')).token
    const routes: [string, string][] = [
      ['GET', '/t/read'],
      ['PUT', '/t/source'],
      ['PUT', '/t/font'],
    ]
    const table: [string, string | undefined, number[]][] = [
      ['none', undefined, [401, 401, 401]],
      ['wrong', 'ms_nope', [401, 401, 401]],
      ['read', read, [200, 403, 403]],
      ['push', push, [200, 200, 403]],
      ['admin', ADMIN, [200, 200, 200]],
    ]
    for (const [label, token, expected] of table) {
      for (const [i, [method, path]] of routes.entries()) {
        const res = await call(app, method, path, token)
        expect(res.status, `${label} ${method} ${path}`).toBe(expected[i])
      }
    }
  })

  it('status per token project × target', async () => {
    const { app } = await setup()
    const readA = (await issue(app, 'read', 'aa')).token
    const pushA = (await issue(app, 'push', 'aa')).token
    const pushAll = (await issue(app, 'push')).token
    const routes: [string, string][] = [
      ['GET', '/t/p/aa'],
      ['GET', '/t/p/bb'],
      ['PUT', '/t/p/aa'],
      ['PUT', '/t/p/bb'],
      ['GET', '/t/read'],
      ['PUT', '/t/global'],
      ['PUT', '/t/font'],
    ]
    const table: [string, string, number[]][] = [
      ['read aa', readA, [200, 403, 403, 403, 200, 403, 403]],
      ['push aa', pushA, [200, 403, 200, 403, 200, 403, 403]],
      ['push all', pushAll, [200, 200, 200, 200, 200, 200, 403]],
      ['admin', ADMIN, [200, 200, 200, 200, 200, 200, 200]],
    ]
    for (const [label, token, expected] of table) {
      for (const [i, [method, path]] of routes.entries()) {
        const res = await call(app, method, path, token)
        expect(res.status, `${label} ${method} ${path}`).toBe(expected[i])
      }
    }
    // 프로젝트가 맞지 않으면 범위보다 먼저 forbidden_project 로 거부한다.
    expect(await (await call(app, 'PUT', '/t/p/bb', readA)).json()).toMatchObject({ error: { code: 'forbidden_project' } })
    expect(await (await call(app, 'PUT', '/t/p/aa', readA)).json()).toMatchObject({ error: { code: 'forbidden' } })
    expect(await (await call(app, 'GET', '/t/p/aa', readA)).json()).toEqual({ project: 'aa' })
    expect(await (await call(app, 'GET', '/t/p/aa', ADMIN)).json()).toEqual({ project: null })
  })

  it('error bodies use ApiError codes', async () => {
    const { app } = await setup()
    expect(await (await call(app, 'GET', '/t/read')).json()).toMatchObject({ error: { code: 'unauthorized' } })
    const read = (await issue(app, 'read')).token
    expect(await (await call(app, 'PUT', '/t/source', read)).json()).toMatchObject({ error: { code: 'forbidden' } })
  })

  it('malformed Authorization header is 401', async () => {
    const { app } = await setup()
    for (const h of ['Basic abc', 'Bearer', 'Bearer  ', ADMIN]) {
      const res = await app.request('/t/read', { headers: { Authorization: h } })
      expect(res.status, h).toBe(401)
    }
  })

  it('admin token of a different length is rejected', async () => {
    const { app } = await setup()
    expect((await call(app, 'GET', '/t/read', ADMIN + 'x')).status).toBe(401)
    expect((await call(app, 'GET', '/t/read', 'a')).status).toBe(401)
  })
})

describe('createApp deps', () => {
  it('rejects a missing db instead of falling back to memory', async () => {
    const config = loadConfig({ AUTH_SECRET: SECRET, PUBLIC_URL: 'https://stamp.example.com' })
    // @ts-expect-error db 는 필수다
    expect(() => createApp({ config })).toThrow(/db/)
  })
})

describe('token management', () => {
  it('token has ms_ prefix and 32 bytes base64url', async () => {
    const { app } = await setup()
    const t = await issue(app, 'push')
    expect(t.token).toMatch(/^ms_[A-Za-z0-9_-]{43}$/)
    expect(t).toMatchObject({ name: 't', scope: 'push' })
  })

  it('rejects bad bodies and non-admin callers', async () => {
    const { app } = await setup()
    const push = (await issue(app, 'push')).token
    const post = (token: string | undefined, body: unknown) =>
      app.request('/api/v1/tokens', {
        method: 'POST',
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
    expect((await post(push, { name: 'x', scope: 'read' })).status).toBe(403)
    expect((await post(undefined, { name: 'x', scope: 'read' })).status).toBe(401)
    expect((await post(ADMIN, { name: 'x', scope: 'owner' })).status).toBe(400)
    expect((await post(ADMIN, { scope: 'read' })).status).toBe(400)
    const bad = await app.request('/api/v1/tokens', {
      method: 'POST',
      headers: { Authorization: `Bearer ${ADMIN}`, 'content-type': 'application/json' },
      body: '{',
    })
    expect(bad.status).toBe(400)
  })

  it('revoked token is 401', async () => {
    const { app } = await setup()
    const t = await issue(app, 'read')
    expect((await call(app, 'GET', '/t/read', t.token)).status).toBe(200)
    const del = await call(app, 'DELETE', `/api/v1/tokens/${t.id}`, ADMIN)
    expect(del.status).toBe(204)
    expect((await call(app, 'GET', '/t/read', t.token)).status).toBe(401)
  })

  it('delete of unknown id is 404 and needs admin', async () => {
    const { app } = await setup()
    const read = (await issue(app, 'read')).token
    expect((await call(app, 'DELETE', '/api/v1/tokens/nope', ADMIN)).status).toBe(404)
    expect((await call(app, 'DELETE', '/api/v1/tokens/nope', read)).status).toBe(403)
  })

  it('token secret stored hashed', async () => {
    const { app, db } = await setup()
    const t = await issue(app, 'read')
    const rows = (await sqlRows(db, 'SELECT * FROM tokens')) as Record<string, unknown>[]
    expect(rows).toHaveLength(1)
    expect(JSON.stringify(rows)).not.toContain(t.token)
    expect(rows[0]!.hash).toMatch(/^[0-9a-f]{64}$/)
  })
})
