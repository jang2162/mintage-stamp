import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import { createServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TokenInfo } from '@mintage/core'
import { checkSetupContract } from '@sillplate/testing/setup-contract'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { createApp } from '../src/app.ts'
import { sha256Token } from '../src/auth.ts'
import { BlobStorage } from '../src/blobs.ts'
import { loadConfig } from '../src/config.ts'
import type { Db } from '../src/db.ts'
import { createLogin } from '../src/login.ts'
import { start } from '../src/main.ts'
import { migrate } from '../src/pg/migrate.ts'
import { JobQueue } from '../src/worker.ts'
import { SECRETS } from './env.ts'
import { fixtureDir } from './fixture-data.ts'
import { ownerPg, rows, serverDb, testDb } from './pg.ts'

vi.mock('@hono/node-server', () => import('./loopback.ts'))

const ADMIN = 'a'.repeat(32)
const P = 'proj-a'
const SELF = 'https://stamp.example.com'
const PASSWORD = 'correct horse battery staple'
const ACCOUNT = { organizationName: '우리 팀', username: 'mina', password: PASSWORD }

/** 쿠키를 들고 있는 브라우저 하나. 이 앱의 화면이 보내는 머리말을 붙인다. */
function browser(app: ReturnType<typeof createApp>) {
  const jar = new Map<string, string>()
  const send = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Response> => {
    const cookie = [...jar].map(([name, value]) => `${name}=${value}`).join('; ')
    const res = await app.request(path, {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: { origin: SELF, cookie, ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
    })
    for (const line of res.headers.getSetCookie()) {
      const [pair = ''] = line.split(';')
      const at = pair.indexOf('=')
      if (/max-age=0/i.test(line)) jar.delete(pair.slice(0, at))
      else jar.set(pair.slice(0, at), pair.slice(at + 1))
    }
    return res
  }
  return { jar, send }
}

/** admin 을 주면 0.2.x 에서 막 올린 서버, 아니면 새로 설치한 서버다. */
async function setup(opts: { admin?: string } = {}) {
  const config = loadConfig({ ...SECRETS, PUBLIC_URL: SELF })
  const db = await serverDb(opts)
  const queue = new JobQueue({ db, blobs: new BlobStorage('/nonexistent'), concurrency: 1, generate: async () => [] })
  const auth = createLogin(config, db.pg)
  const app = createApp({ config, db, blobs: new BlobStorage(mkdtempSync(join(tmpdir(), 'mintage-login-'))), queue, auth })
  const printed: string[] = []
  await auth.announceSetup((line) => printed.push(line))
  const key = /#([0-9A-Z-]{23})$/m.exec(printed.join('\n'))?.[1]
  const bearer = (token: string, method: string, path: string, body?: unknown) =>
    app.request(path, {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    })
  return { app, db, auth, key, printed, bearer, page: browser(app) }
}

async function signedIn(opts: { admin?: string } = {}) {
  const env = await setup(opts)
  expect((await env.page.send('POST', '/api/auth/setup', { key: env.key, ...ACCOUNT })).status).toBe(200)
  return env
}

const meta = async (db: Db) => JSON.stringify(await rows(db, 'SELECT * FROM meta ORDER BY key'))

// 로그인할 때마다 한 줄을 남긴다. 시험의 출력에 섞이지 않게 한다.
vi.spyOn(console, 'log').mockImplementation(() => undefined)
afterEach(() => {
  vi.useRealTimers()
})

describe('a new server', () => {
  it('is closed until someone with the key from the log makes the first account', async () => {
    const env = await setup()
    expect(env.printed[0]).toBe('mintage-stamp의 초기 설정이 필요합니다.')
    for (const path of ['/api/v1/tokens', '/api/v1/presets', '/api/v1/orgs/default/projects', '/api/v1/health', '/api/v1/nope']) {
      const res = await env.app.request(path)
      expect(res.status, path).toBe(401)
    }
    // 화면과 에이전트용 안내는 열려 있다. 안내에는 비밀이 없다.
    expect((await env.app.request('/llms.txt')).status).toBe(200)
    expect((await env.app.request('/ready')).status).toBe(200)
    expect(await (await env.app.request('/api/config')).json()).toMatchObject({
      publicUrl: SELF,
      auth: { setup: { required: true, previousToken: false } },
    })

    expect((await env.page.send('POST', '/api/auth/setup', { key: '00000-00000-00000-00000', ...ACCOUNT })).status).toBe(401)
    expect((await env.page.send('POST', '/api/auth/setup', { key: env.key, ...ACCOUNT })).status).toBe(200)
    expect((await env.page.send('GET', '/api/v1/tokens')).status).toBe(200)
    expect((await env.app.request('/api/v1/health')).status).toBe(200)
  })

  it('answers in the shape of the address when it is closed', async () => {
    const { app } = await setup()
    expect(await (await app.request('/api/v1/tokens')).json()).toEqual({ error: { code: 'unauthorized', message: '로그인이 필요합니다' } })
    const org = await app.request('/api/v1/orgs/default/projects')
    expect(org.headers.get('content-type')).toBe('application/problem+json')
    expect(await org.json()).toMatchObject({ code: 'unauthenticated', userMessage: '로그인이 필요합니다' })
  })
})

describe('a signed-in person', () => {
  it('can read and write everything', async () => {
    const env = await signedIn()
    expect((await env.page.send('PUT', `/api/v1/orgs/default/projects/${P}`)).status).toBe(200)
    for (const path of [`/api/v1/projects/${P}/config`, '/api/v1/presets', '/api/v1/tokens']) {
      expect((await env.page.send('GET', path)).status, path).toBe(200)
    }
    const body = { confirm: P }
    expect((await env.page.send('DELETE', `/api/v1/projects/${P}`, body)).status).toBe(204)
  })

  it('is not impersonated by a page of another site, and nothing changes', async () => {
    const env = await signedIn()
    await env.page.send('PUT', `/api/v1/projects/${P}`)
    const path = `/api/v1/projects/${P}/config`
    const config = { locales: ['en', 'ko'], profiles: {} }
    for (const headers of [
      { origin: 'https://evil.example' },
      { origin: 'https://stamp.example.com.evil.example' },
      { origin: 'null' },
      { 'sec-fetch-site': 'same-site' },
      { 'sec-fetch-site': 'cross-site' },
    ] as Record<string, string>[]) {
      const res = await env.page.send('PUT', path, config, { 'if-match': '"v1"', ...headers })
      expect(res.status, JSON.stringify(headers)).toBe(403)
      expect(await res.json()).toMatchObject({ error: { code: 'csrf' } })
    }
    expect((await rows(env.db, 'SELECT count(*) AS n FROM project_configs'))[0]).toEqual({ n: 1 })
    expect((await env.page.send('PUT', path, config, { 'if-match': '"v1"' })).status).toBe(200)
  })

  it('is not recognized by the cookie once there is an Authorization header, and a session is no bearer token', async () => {
    const env = await signedIn()
    const wrong = { Authorization: 'Bearer wrong' }
    expect((await env.page.send('GET', '/api/v1/tokens', undefined, wrong)).status).toBe(401)
    const values = [...env.page.jar.values()]
    const stored = await rows<{ token: string }>(env.db, 'SELECT token FROM core.session')
    for (const value of [...values, ...values.map(decodeURIComponent), ...stored.map((s) => s.token)]) {
      expect((await env.bearer(value, 'GET', '/api/v1/tokens')).status).toBe(401)
    }
  })

  it('is signed out everywhere at once by the sign-out of that browser only', async () => {
    const env = await signedIn()
    const other = browser(env.app)
    expect((await other.send('POST', '/api/auth/sign-in', { login: 'mina', password: PASSWORD })).status).toBe(200)
    expect((await env.page.send('POST', '/api/auth/sign-out')).status).toBe(204)
    expect((await env.page.send('GET', '/api/v1/tokens')).status).toBe(401)
    expect((await other.send('GET', '/api/v1/tokens')).status).toBe(200)
  })
})

describe('tokens', () => {
  it('an admin token manages presets but never other tokens', async () => {
    const env = await signedIn()
    const issue = async (body: object) => env.page.send('POST', '/api/v1/tokens', body)
    await env.page.send('PUT', `/api/v1/projects/${P}`)
    expect((await issue({ name: 'x', scope: 'admin', project: P })).status).toBe(400)
    const { id, token } = (await (await issue({ name: 'laptop', scope: 'admin' })).json()) as { id: string; token: string }

    expect((await env.bearer(token, 'DELETE', `/api/v1/projects/${P}`, { confirm: P })).status).toBe(204)
    expect((await env.bearer(token, 'GET', '/api/v1/tokens')).status).toBe(200)
    // 새어 나간 토큰으로 새 토큰을 만들어 두면 폐기해도 소용이 없다.
    for (const [method, path, body] of [
      ['POST', '/api/v1/tokens', { name: 'y', scope: 'read' }],
      ['DELETE', `/api/v1/tokens/${id}`, undefined],
    ] as const) {
      const res = await env.bearer(token, method, path, body)
      expect(res.status, method).toBe(403)
      expect(await res.json()).toMatchObject({ error: { code: 'forbidden' } })
    }
    expect((await env.page.send('DELETE', `/api/v1/tokens/${id}`)).status).toBe(204)
    expect((await env.bearer(token, 'GET', '/api/v1/tokens')).status).toBe(401)
  })
})

describe('a server that used MINTAGE_ADMIN_TOKEN', () => {
  it('keeps accepting its tokens before and after somebody makes an account', async () => {
    const env = await setup({ admin: ADMIN })
    expect(env.printed[0]).toBe('mintage-stamp의 로그인 계정을 만들어야 합니다.')
    expect((await env.bearer(ADMIN, 'PUT', `/api/v1/projects/${P}`)).status).toBe(200)
    const { token } = (await (await env.bearer(ADMIN, 'POST', '/api/v1/tokens', { name: 'ci', scope: 'push' })).json()) as { token: string }
    expect((await env.bearer(token, 'GET', `/api/v1/projects/${P}/sources`)).status).toBe(200)
    expect((await env.app.request('/api/v1/tokens')).status).toBe(401)
    expect(await (await env.app.request('/api/config')).json()).toMatchObject({ auth: { setup: { required: true, previousToken: true } } })

    expect((await env.page.send('POST', '/api/auth/setup', { previousToken: `${ADMIN}x`, ...ACCOUNT })).status).toBe(401)
    expect((await env.page.send('POST', '/api/auth/setup', { previousToken: ADMIN, ...ACCOUNT })).status).toBe(200)
    expect((await env.page.send('GET', `/api/v1/projects/${P}/config`)).status).toBe(200)
    for (const t of [ADMIN, token]) expect((await env.bearer(t, 'GET', `/api/v1/projects/${P}/sources`)).status).toBe(200)
    // 계정은 하나만 이 길로 만든다.
    expect((await env.page.send('POST', '/api/auth/setup', { previousToken: ADMIN, ...ACCOUNT, username: 'second' })).status).toBe(409)
  })

  it('shows the old token first in the list, with its end and its last use', async () => {
    const env = await signedIn({ admin: ADMIN })
    await env.page.send('POST', '/api/v1/tokens', { name: 'ci', scope: 'push' })
    const list = async () => (await (await env.page.send('GET', '/api/v1/tokens')).json()) as TokenInfo[]
    const [previous, issued] = await list()
    expect(previous).toMatchObject({
      id: 'previous-admin-token',
      name: '이전 관리자 토큰',
      scope: 'admin',
      project: null,
      lastUsedAt: null,
    })
    const days = (Date.parse(previous!.expiresAt!) - Date.now()) / 86_400_000
    expect(days).toBeGreaterThan(89.9)
    expect(days).toBeLessThanOrEqual(90)
    expect(issued).toMatchObject({ name: 'ci', expiresAt: null })

    await env.bearer(ADMIN, 'GET', '/api/v1/presets')
    expect((await list())[0]!.lastUsedAt).not.toBeNull()
    expect((await env.page.send('DELETE', '/api/v1/tokens/previous-admin-token')).status).toBe(204)
    expect((await env.page.send('DELETE', '/api/v1/tokens/previous-admin-token')).status).toBe(404)
    expect((await list()).map((t) => t.name)).toEqual(['ci'])
    expect((await env.bearer(ADMIN, 'GET', '/api/v1/presets')).status).toBe(401)
  })

  it('making the account with the old token does not count as a use of it', async () => {
    const env = await setup({ admin: ADMIN })
    await env.page.send('POST', '/api/auth/setup', { previousToken: ADMIN, ...ACCOUNT })
    const [previous] = (await (await env.page.send('GET', '/api/v1/tokens')).json()) as TokenInfo[]
    expect(previous!.lastUsedAt).toBeNull()
  })

  it('tells the holder of an expired token what to do, and nobody else', async () => {
    const env = await signedIn({ admin: ADMIN })
    await rows(env.db, `UPDATE meta SET value = '2026-01-01T00:00:00.000Z' WHERE key = 'previous_admin_token.expires_at'`)
    const expired = await env.bearer(ADMIN, 'GET', '/api/v1/presets')
    expect(expired.status).toBe(401)
    expect(await expired.json()).toMatchObject({ error: { message: expect.stringContaining('이전 관리자 토큰이 만료되었습니다') } })
    const wrong = await env.bearer('b'.repeat(32), 'GET', '/api/v1/presets')
    expect(await wrong.json()).toMatchObject({ error: { message: '토큰이 올바르지 않습니다' } })
  })

  it('never stores the token itself', async () => {
    const env = await signedIn({ admin: ADMIN })
    await env.bearer(ADMIN, 'GET', '/api/v1/presets')
    const stored = await meta(env.db)
    expect(stored).toContain(sha256Token(ADMIN))
    expect(stored).not.toContain(ADMIN)
  })
})

describe('a server that came straight from 0.1.0', () => {
  it('is not taken for a new one: every token keeps working before there is an account', async () => {
    const tokens = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures/0.1.0/tokens.json'), 'utf8')) as Record<string, string>
    const target = await testDb('roles', { migrated: false })
    const dataDir = fixtureDir()
    const pg = ownerPg(target, dataDir)
    const lines: string[] = []
    await migrate(pg, dataDir, (line) => lines.push(line))
    expect(lines.join('\n')).toMatch(/MINTAGE_ADMIN_TOKEN이던 토큰은 \d{4}-\d\d-\d\d까지 계속 쓸 수 있습니다/)
    expect(lines.join('\n')).not.toContain(tokens.admin)
    // 두 번째 migrate 는 만료일을 미루지 않고 다시 알리지도 않는다.
    const again: string[] = []
    await migrate(pg, dataDir, (line) => again.push(line))
    expect(again.join('\n')).not.toContain('MINTAGE_ADMIN_TOKEN')

    const printed: string[] = []
    const env = { ...SECRETS, PUBLIC_URL: SELF, MINTAGE_DATA_DIR: dataDir, DATABASE_URL: target.ownerUrl }
    const server = await start(env, { port: 0, generate: async () => [], print: (line) => printed.push(line) })
    onTestFinished(() => server.close())
    expect(printed[0]).toBe('mintage-stamp의 로그인 계정을 만들어야 합니다.')
    const status = async (token: string, path: string) =>
      (await fetch(new URL(path, server.url), { headers: { Authorization: `Bearer ${token}` } })).status
    expect(await status(tokens.admin!, '/api/v1/tokens')).toBe(200)
    expect(await status(tokens.push!, '/api/v1/projects')).toBe(200)
    expect(await status(tokens.read!, '/api/v1/projects/tote-notes/sources')).toBe(200)
    expect(await status(tokens.read!, '/api/v1/projects/tote/sources')).toBe(403)
    expect(await status(tokens.revoked!, '/api/v1/projects')).toBe(401)
  })
})

describe('the running process', () => {
  const SERVER = join(import.meta.dirname, '..')
  const children: ChildProcess[] = []
  afterEach(() => {
    for (const child of children.splice(0)) child.kill('SIGKILL')
  })

  it('keeps the first-setup contract of sillplate', async () => {
    const target = await testDb()
    const port = await new Promise<number>((resolve) => {
      const probe = createServer().listen(0, '127.0.0.1', () => {
        const { port: free } = probe.address() as AddressInfo
        probe.close(() => resolve(free))
      })
    })
    const env = {
      PATH: process.env.PATH,
      ...SECRETS,
      PUBLIC_URL: SELF,
      HOST: '127.0.0.1',
      PORT: String(port),
      MINTAGE_DATA_DIR: mkdtempSync(join(tmpdir(), 'mintage-contract-')),
      DATABASE_URL: target.appUrl,
    }
    const node = (args: string[]) => {
      const child = spawn(process.execPath, ['--import', './src/instrument.ts', 'src/cli.ts', ...args], { cwd: SERVER, env })
      children.push(child)
      const text = { out: '', err: '' }
      child.stdout.on('data', (d) => (text.out += d))
      child.stderr.on('data', (d) => (text.err += d))
      return { text, closed: new Promise<number | null>((resolve) => child.once('close', resolve)) }
    }
    const server = node(['serve'])
    await vi.waitFor(() => expect(server.text.out, server.text.err).toContain('새 키 발급'), { timeout: 20_000, interval: 100 })
    expect(server.text.out).toContain('새 키 발급: docker compose exec mintage mintage-server setup key')

    const checked = await checkSetupContract({
      baseUrl: `http://127.0.0.1:${port}`,
      publicUrl: SELF,
      readLog: () => server.text.out + server.text.err,
      run: async (args) => {
        const command = node(args)
        if ((await command.closed) !== 0) throw new Error(command.text.err)
        return command.text.out
      },
      // 옛 주소(`/api/v1/tokens` 등)의 오류는 0.1.0 의 모양이라 계약의 대상이 아니다.
      protectedPaths: ['/api/v1/orgs/default/projects', '/api/v1/orgs/default/presets'],
    })
    expect(checked).toContain('2단계 인증을 켜면 비밀번호만으로 열리지 않는다')
    expect(checked).toContain('로그인 방식을 바꾸면 도는 서버가 따른다')
  }, 90_000)
})
