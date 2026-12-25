import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../src/app.ts'
import { BlobStorage } from '../src/blobs.ts'
import { loadConfig } from '../src/config.ts'
import { start } from '../src/main.ts'
import { JobQueue } from '../src/worker.ts'
import { rows, serverDb, testDb } from './pg.ts'

vi.mock('@hono/node-server', () => import('./loopback.ts'))

const ADMIN = 'a'.repeat(32)
const P = 'proj-a'
const SELF = 'https://stamp.example.com'

async function setup(env: Record<string, string> = {}) {
  const config = loadConfig({ MINTAGE_ADMIN_TOKEN: ADMIN, MINTAGE_PUBLIC_URL: SELF, ...env })
  const db = await serverDb()
  const blobs = new BlobStorage(mkdtempSync(join(tmpdir(), 'mintage-session-')))
  const queue = new JobQueue({ db, blobs, concurrency: 1, generate: async () => [] })
  const app = createApp({ config, db, blobs, queue })
  /** 소켓 주소를 흉내 낸다(node-server 가 c.env.incoming 으로 넘기는 자리). */
  const request = (path: string, init: RequestInit = {}, ip = '10.0.0.1') =>
    app.request(path, init, { incoming: { socket: { remoteAddress: ip } } })
  const login = (token: string, remember = false, headers: Record<string, string> = {}, ip?: string) =>
    request(
      '/api/v1/session',
      { method: 'POST', body: JSON.stringify({ token, remember }), headers: { 'content-type': 'application/json', ...headers } },
      ip,
    )
  const cookieOf = (res: Response): string => {
    const m = /mintage_session=([^;]*)/.exec(res.headers.get('set-cookie') ?? '')
    expect(m, 'set-cookie').not.toBeNull()
    return `mintage_session=${m![1]}`
  }
  const loggedIn = async () => cookieOf(await login(ADMIN))
  const admin = (method: string, path: string, body?: BodyInit) =>
    request(path, { method, body, headers: { Authorization: `Bearer ${ADMIN}` } })
  /** 웹 화면이 보내는 모양의 쓰기 요청. headers 로 일부를 빼거나 바꾼다. */
  const webWrite = (cookie: string, method: string, path: string, body?: BodyInit, headers: Record<string, string> = {}) =>
    request(path, {
      method,
      body,
      headers: { cookie, origin: SELF, 'x-mintage-client': 'web', 'content-type': 'application/json', ...headers },
    })
  return { app, db, config, request, login, cookieOf, loggedIn, admin, webWrite }
}

const configBody = (locales: string[]) => JSON.stringify({ locales, profiles: {} })

afterEach(() => {
  vi.useRealTimers()
})

describe('web session login', () => {
  it('login with admin token sets httpOnly strict cookie', async () => {
    const env = await setup()
    const res = await env.login(ADMIN)
    expect(res.status).toBe(204)
    const sc = res.headers.get('set-cookie') ?? ''
    expect(sc).toMatch(/^mintage_session=[A-Za-z0-9_-]{43};/)
    expect(sc).toMatch(/HttpOnly/i)
    expect(sc).toMatch(/SameSite=Strict/i)
    expect(sc).toMatch(/Path=\//)
    // 유지하지 않으면 브라우저 세션 쿠키다.
    expect(sc).not.toMatch(/Max-Age|Expires/i)
    // DB 에는 세션 id 원문이 아니라 sha256 만 있다.
    const id = /mintage_session=([^;]*)/.exec(sc)![1]!
    const stored = (await rows(env.db, 'SELECT id_hash, created_at, expires_at FROM sessions')) as {
      id_hash: string
      created_at: string
      expires_at: string
    }[]
    expect(stored).toHaveLength(1)
    expect(stored[0]!.id_hash).not.toBe(id)
    expect(stored[0]!.id_hash).toMatch(/^[0-9a-f]{64}$/)
    const hours = (Date.parse(stored[0]!.expires_at) - Date.parse(stored[0]!.created_at)) / 3_600_000
    expect(hours).toBe(12)
    expect(await (await env.request('/api/v1/session', { headers: { cookie: env.cookieOf(res) } })).json()).toEqual({
      authenticated: true,
    })
    expect(await (await env.request('/api/v1/session')).json()).toEqual({ authenticated: false })
  })

  it('remember sets max-age 30 days', async () => {
    const env = await setup()
    const res = await env.login(ADMIN, true)
    expect(res.status).toBe(204)
    expect(res.headers.get('set-cookie')).toMatch(/Max-Age=2592000/)
    const row = (await rows(env.db, 'SELECT created_at, expires_at FROM sessions'))[0] as { created_at: string; expires_at: string }
    expect((Date.parse(row.expires_at) - Date.parse(row.created_at)) / 86_400_000).toBe(30)
  })

  it('login with normal token is 401', async () => {
    const env = await setup()
    const issued = await env.admin('POST', '/api/v1/tokens', JSON.stringify({ name: 'ci', scope: 'push' }))
    expect(issued.status).toBe(201)
    const { token } = (await issued.json()) as { token: string }
    for (const t of [token, 'b'.repeat(32), '']) {
      const res = await env.login(t)
      expect(res.status).toBe(401)
      expect(await res.json()).toMatchObject({ error: { code: 'unauthorized' } })
      expect(res.headers.get('set-cookie')).toBeNull()
    }
    expect((await env.request('/api/v1/session', { method: 'POST', body: 'nope' })).status).toBe(400)
    expect((await rows(env.db, 'SELECT count(*) AS n FROM sessions'))[0]).toEqual({ n: 0 })
  })

  it('secure flag when PUBLIC_URL is https', async () => {
    expect((await (await setup()).login(ADMIN)).headers.get('set-cookie')).toMatch(/;\s*Secure/i)
    const plain = await setup({ MINTAGE_PUBLIC_URL: 'http://localhost:8080' })
    expect((await plain.login(ADMIN)).headers.get('set-cookie')).not.toMatch(/Secure/i)
  })
})

describe('cookie authentication', () => {
  it('cookie authenticates api reads', async () => {
    const env = await setup()
    expect((await env.admin('PUT', `/api/v1/projects/${P}`)).status).toBe(200)
    const cookie = await env.loggedIn()
    // 프로젝트 경로, 전역 읽기, 모든 프로젝트만 되는 읽기가 모두 된다(admin + 모든 프로젝트).
    for (const path of [`/api/v1/projects/${P}/config`, '/api/v1/presets', '/api/v1/tokens']) {
      expect((await env.request(path, { headers: { cookie } })).status, path).toBe(200)
    }
    expect((await env.request('/api/v1/tokens', { headers: { cookie: 'mintage_session=bogus' } })).status).toBe(401)
    expect((await env.request('/api/v1/tokens')).status).toBe(401)
  })

  it('cookie write needs X-Mintage-Client', async () => {
    const env = await setup()
    const cookie = await env.loggedIn()
    const res = await env.webWrite(cookie, 'PUT', `/api/v1/projects/${P}`, undefined, { 'x-mintage-client': '' })
    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ error: { code: 'csrf' } })
    expect((await env.webWrite(cookie, 'PUT', `/api/v1/projects/${P}`, undefined, { 'x-mintage-client': 'cli' })).status).toBe(403)
    expect((await env.admin('GET', `/api/v1/projects/${P}/config`)).status).toBe(404)
    expect((await env.webWrite(cookie, 'PUT', `/api/v1/projects/${P}`)).status).toBe(200)
  })

  it('cookie write from other origin is 403 and changes nothing', async () => {
    const env = await setup()
    expect((await env.admin('PUT', `/api/v1/projects/${P}`)).status).toBe(200)
    const cookie = await env.loggedIn()
    const before = await (await env.admin('GET', `/api/v1/projects/${P}/config`)).json()
    const path = `/api/v1/projects/${P}/config`
    const attempts: Record<string, string>[] = [
      { origin: 'https://evil.example' },
      { origin: 'https://stamp.example.com.evil.example' },
      { origin: 'http://stamp.example.com' },
      { origin: 'null' },
      { origin: '' },
      { origin: 'https://evil.example', 'x-mintage-client': '' },
    ]
    for (const headers of attempts) {
      const res = await env.webWrite(cookie, 'PUT', path, configBody(['en', 'ko']), { 'if-match': '"v1"', ...headers })
      expect(res.status, JSON.stringify(headers)).toBe(403)
      expect(await res.json()).toMatchObject({ error: { code: 'csrf' } })
    }
    // 설정 판 그대로.
    expect(await (await env.admin('GET', path)).json()).toEqual(before)
    expect((await rows(env.db, 'SELECT count(*) AS n FROM project_configs'))[0]).toEqual({ n: 1 })
    // 요청 자신의 호스트(PUBLIC_URL 과 다른 주소로 닿은 경우)는 된다.
    const own = await env.request('http://10.0.0.5:8080' + path, {
      method: 'PUT',
      body: configBody(['en', 'ko']),
      headers: { cookie, origin: 'http://10.0.0.5:8080', 'x-mintage-client': 'web', 'if-match': '"v1"' },
    })
    expect(own.status).toBe(200)
  })

  it('bearer write ignores csrf rules', async () => {
    const env = await setup()
    const res = await env.request(`/api/v1/projects/${P}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${ADMIN}`, origin: 'https://evil.example' },
    })
    expect(res.status).toBe(200)
    // Authorization 이 있으면 쿠키를 보지 않는다(틀린 토큰 + 유효 쿠키 = 401).
    const cookie = await env.loggedIn()
    expect((await env.request('/api/v1/tokens', { headers: { cookie, Authorization: 'Bearer wrong' } })).status).toBe(401)
  })

  it('logout invalidates session', async () => {
    const env = await setup()
    const cookie = await env.loggedIn()
    expect((await env.request('/api/v1/tokens', { headers: { cookie } })).status).toBe(200)
    const res = await env.request('/api/v1/session', { method: 'DELETE', headers: { cookie } })
    expect(res.status).toBe(204)
    expect(res.headers.get('set-cookie')).toMatch(/mintage_session=;.*Max-Age=0/)
    expect((await env.request('/api/v1/tokens', { headers: { cookie } })).status).toBe(401)
    expect((await rows(env.db, 'SELECT count(*) AS n FROM sessions'))[0]).toEqual({ n: 0 })
    // 쿠키 없이 불러도 204.
    expect((await env.request('/api/v1/session', { method: 'DELETE' })).status).toBe(204)
  })

  it('expired session is 401', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-01T00:00:00Z') })
    const env = await setup()
    const cookie = await env.loggedIn()
    vi.setSystemTime(new Date('2026-12-01T11:59:59Z'))
    expect((await env.request('/api/v1/tokens', { headers: { cookie } })).status).toBe(200)
    vi.setSystemTime(new Date('2026-12-01T12:00:00Z'))
    expect((await env.request('/api/v1/tokens', { headers: { cookie } })).status).toBe(401)
    expect(await (await env.request('/api/v1/session', { headers: { cookie } })).json()).toEqual({ authenticated: false })
    // 만료된 행은 조회 때 지워진다.
    expect((await rows(env.db, 'SELECT count(*) AS n FROM sessions'))[0]).toEqual({ n: 0 })
  })

  it('rotating admin token drops sessions', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'mintage-rotate-'))
    const { appUrl } = await testDb()
    const boot = (token: string) =>
      start({ MINTAGE_ADMIN_TOKEN: token, MINTAGE_PUBLIC_URL: SELF, MINTAGE_DATA_DIR: dataDir, DATABASE_URL: appUrl }, { port: 0 })
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const loginAt = async (url: string, token: string) => {
      const res = await fetch(`${url}/api/v1/session`, {
        method: 'POST',
        body: JSON.stringify({ token, remember: true }),
        headers: { 'content-type': 'application/json' },
      })
      expect(res.status).toBe(204)
      return /mintage_session=[^;]*/.exec(res.headers.get('set-cookie')!)![0]
    }
    const status = async (url: string, cookie: string) => (await fetch(`${url}/api/v1/tokens`, { headers: { cookie } })).status

    let running = await boot(ADMIN)
    const cookie = await loginAt(running.url, ADMIN)
    expect(await status(running.url, cookie)).toBe(200)
    await running.close()

    // 같은 관리 토큰으로 다시 띄우면 세션이 남는다.
    running = await boot(ADMIN)
    expect(await status(running.url, cookie)).toBe(200)
    await running.close()

    // 관리 토큰이 바뀌면 옛 세션은 401 이다.
    const NEXT = 'n'.repeat(32)
    running = await boot(NEXT)
    try {
      expect(await status(running.url, cookie)).toBe(401)
      expect(await status(running.url, await loginAt(running.url, NEXT))).toBe(200)
    } finally {
      await running.close()
    }
  })
})

describe('login rate limit', () => {
  it('11th failed login in a minute is 429', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-01T00:00:00Z') })
    const env = await setup()
    for (let i = 0; i < 10; i++) expect((await env.login('wrong')).status).toBe(401)
    const res = await env.login(ADMIN)
    expect(res.status).toBe(429)
    expect(await res.json()).toMatchObject({ error: { code: 'too_many_attempts' } })
    // 다른 IP 는 따로 센다.
    expect((await env.login(ADMIN, false, {}, '10.0.0.2')).status).toBe(204)
    // 1분이 지나면 다시 된다.
    vi.setSystemTime(new Date('2026-12-01T00:01:00Z'))
    expect((await env.login(ADMIN)).status).toBe(204)
  })

  it('trust proxy uses rightmost forwarded ip', async () => {
    const env = await setup({ MINTAGE_TRUST_PROXY: '1' })
    // 앞쪽 값은 클라이언트가 위조할 수 있으니 무시하고, 프록시가 붙인 맨 오른쪽 값으로 센다.
    for (let i = 0; i < 10; i++) {
      expect((await env.login('wrong', false, { 'x-forwarded-for': `192.0.2.${i}, 203.0.113.7` })).status).toBe(401)
    }
    expect((await env.login(ADMIN, false, { 'x-forwarded-for': '198.51.100.1, 203.0.113.7' })).status).toBe(429)
    expect((await env.login(ADMIN, false, { 'x-forwarded-for': '203.0.113.7, 203.0.113.8' })).status).toBe(204)
  })

  it('without trust proxy forwarded header is ignored', async () => {
    const env = await setup()
    for (let i = 0; i < 10; i++) {
      expect((await env.login('wrong', false, { 'x-forwarded-for': `203.0.113.${i}` })).status).toBe(401)
    }
    expect((await env.login(ADMIN, false, { 'x-forwarded-for': '198.51.100.99' })).status).toBe(429)
  })
})
