import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { runCli } from '../src/cli.ts'
import { RETIRED, schema } from '../src/config.ts'
import { superPool, testDb } from './pg.ts'
import { SECRETS } from './env.ts'

const ROOT = join(import.meta.dirname, '../../..')
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8')

describe('compose.yaml', () => {
  const compose = read('compose.yaml')

  it('passes only variables the server reads', () => {
    // postgres 서비스의 환경 변수는 서버의 것이 아니다.
    const start = compose.indexOf('\n  postgres:')
    const own = compose.slice(0, start) + compose.slice(compose.indexOf('\n  # DB 를 올리고', start))
    const passed = new Set([...own.matchAll(/^ {2,6}([A-Z][A-Z0-9_]+): /gm)].map((m) => m[1]!))
    // pg 가 직접 읽는 표준 변수다.
    expect(passed.delete('PGPASSWORD')).toBe(true)
    expect(passed.size).toBeGreaterThan(10)
    // 없어진 이름도 넘겨야 `.env` 에 남아 있는 것을 서버가 알린다.
    expect([...passed].filter((name) => !(name in schema.shape)).sort()).toEqual(Object.keys(RETIRED).sort())
  })

  it('every value it takes is in .env.example or has a default', () => {
    const example = read('.env.example')
    const required = new Set([...compose.matchAll(/\$\{([A-Z0-9_]+):\?/g)].map((m) => m[1]!))
    expect([...required].sort()).toEqual(['AUTH_SECRET', 'DATA_HOST_DIR', 'POSTGRES_PASSWORD', 'PUBLIC_URL', 'SECRET_ENCRYPTION_KEYS'])
    for (const name of required) expect(example, name).toContain(name)
  })

  it('keeps the container port and the network that 0.1.0 override files and proxies rely on', () => {
    const mintage = compose.slice(compose.indexOf('\n  mintage:'), compose.indexOf('\nconfigs:'))
    expect(mintage).toMatch(/^ {6}PORT: 8080$/m)
    // 호스트 쪽만 바꿀 수 있다.
    expect(mintage.match(/^ {4}ports:\n((?: {6}- .*\n)+)/m)?.[1]).toBe("      - '${MINTAGE_PORT:-8080}:8080'\n")
    // 적혀 있어야 override 의 `networks: [proxy]` 와 합쳐진다. 빠지면 postgres 를 못 찾는다.
    expect(mintage).toMatch(/^ {4}networks:\n {6}- default$/m)
  })

  it('creates and uses the server login with the one password', () => {
    // 로그인을 만드는 자리와 접속하는 자리가 다르면 서버가 인증에서 막힌다.
    expect(compose).toContain('-v password="$$POSTGRES_PASSWORD"')
    expect(new Set(compose.match(/(?<=^ +(?:PGPASSWORD|POSTGRES_PASSWORD): ).*/gm))).toEqual(
      new Set(['${POSTGRES_PASSWORD:?POSTGRES_PASSWORD is required}']),
    )
    expect(compose).not.toContain('APP_DB_PASSWORD')
  })

  it('never nests a required check inside a default', () => {
    // Compose 2.x 는 바깥 값이 있어도 안쪽의 `:?` 를 먼저 본다.
    expect(compose).not.toMatch(/\$\{[^}]*\$\{[^}]*\?/)
  })

  it('migrate names PUBLIC_URL when it is empty', async () => {
    const lines: string[] = []
    const env = { PUBLIC_URL: '', ...SECRETS, DATABASE_URL: 'postgres://x@127.0.0.1:1/x' }
    const code = await runCli(['migrate'], env, { out: (l) => void lines.push(l), err: (l) => void lines.push(l) })
    expect(code).toBe(1)
    expect(lines.join('\n')).toMatch(/PUBLIC_URL: .*필수/)
  })

  it('backs up before it migrates, and stops there when the backup fails', () => {
    const service = (name: string) => compose.match(new RegExp(`^  ${name}:\\n((?:    .*\\n|\\n)+)`, 'm'))![1]!
    // 성공으로 끝나야만 넘어간다. 무엇을 하는지는 scripts/image-check.sh 가 본다.
    expect(service('migrate')).toContain('    depends_on:\n      backup:\n        condition: service_completed_successfully\n')
    // 판이 다르면 pg_dump 가 서버를 읽지 못한다.
    expect(service('postgres')).toMatch(/^ {4}image: &postgres-image postgres:/m)
    expect(service('backup')).toMatch(/^ {4}image: \*postgres-image$/m)
  })

  it('builds the shared image in one service only', () => {
    expect(compose.match(/^ {4}build: /gm)).toHaveLength(1)
  })
})

describe('grant-app-login', () => {
  const env = (url: string) => ({ PUBLIC_URL: 'http://localhost', ...SECRETS, DATABASE_URL: url })
  const run = async (args: string[], url: string) => {
    const lines: string[] = []
    const code = await runCli(args, env(url), { out: (l) => void lines.push(l), err: (l) => void lines.push(l) })
    return { code, text: lines.join('\n') }
  }

  it('gives a login with an awkward name what the server needs and no direct access to tenant tables', async () => {
    const db = await testDb()
    const pool = superPool(db)
    const login = `app"${Math.random().toString(36).slice(2)} x`
    const quoted = `"${login.replaceAll('"', '""')}"`
    await pool.query(`CREATE ROLE ${quoted} LOGIN`)
    try {
      expect(await run(['grant-app-login', login], db.ownerUrl)).toMatchObject({ code: 0 })
      expect((await run(['grant-app-login', login], db.ownerUrl)).code).toBe(0)
      const can = async (table: string, right: string) =>
        (await pool.query('SELECT has_table_privilege($1::text, $2, $3) AS ok', [login, table, right])).rows[0].ok
      expect(await can('public.meta', 'INSERT')).toBe(true)
      expect(await can('core.session', 'DELETE')).toBe(true)
      expect(await can('public.kysely_migration', 'SELECT')).toBe(true)
      expect(await can('public.kysely_migration', 'INSERT')).toBe(false)
      expect(await can('public.tokens', 'SELECT')).toBe(false)
    } finally {
      await pool.query(`DROP OWNED BY ${quoted}`)
      await pool.query(`DROP ROLE ${quoted}`)
    }
  })

  it('says which login is missing', async () => {
    const result = await run(['grant-app-login', 'nobody_here'], (await testDb()).ownerUrl)
    expect(result.code).toBe(1)
    expect(result.text).toContain('nobody_here')
    expect((await run(['grant-app-login'], 'postgres://x')).code).toBe(2)
  })
})
