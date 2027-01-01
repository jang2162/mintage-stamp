import { API_LEVEL, CORE_VERSION, RENDERER_VERSION } from '@mintage/core'
import { describe, expect, it, vi } from 'vitest'
import { loadConfig } from '../src/config.ts'
import { bareApp } from './bare-app.ts'
import { rows, serverDb } from './pg.ts'
import { SECRET } from './env.ts'

const config = loadConfig({ AUTH_SECRET: SECRET, PUBLIC_URL: 'https://stamp.example.com' })

describe('GET /api/v1/health', () => {
  it('health is public and reports api level', async () => {
    const app = bareApp(config)
    const res = await app.request('/api/v1/health')
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.ok).toBe(true)
    expect(body.api).toBe(API_LEVEL)
    expect(body.core).toBe(CORE_VERSION)
    expect(body.renderer).toBe(RENDERER_VERSION)
    expect(typeof body.version).toBe('string')
  })
})

describe('operations', () => {
  it('/health answers without the database', async () => {
    const res = await bareApp(config).request('/health')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ status: 'ok' })
  })

  it('/ready checks the database and both kinds of migrations', async () => {
    const db = await serverDb()
    const app = bareApp(config, db)
    const ready = async () => {
      const res = await app.request('/ready')
      return { status: res.status, type: res.headers.get('content-type'), body: await res.json() }
    }
    expect(await ready()).toMatchObject({ status: 200, body: { status: 'ready', checks: { db: 'ok', migrations: 'ok' } } })

    // 이 버전이 아는 서비스 마이그레이션 하나가 적용되지 않은 DB.
    const [name] = await rows<{ name: string; timestamp: string }>(db, 'DELETE FROM kysely_migration RETURNING *')
    expect(await ready()).toMatchObject({
      status: 503,
      type: 'application/problem+json',
      body: { code: 'unavailable', checks: { db: 'ok', migrations: 'failed' } },
    })
    await rows(db, 'INSERT INTO kysely_migration (name, timestamp) VALUES (?, ?)', [name!.name, name!.timestamp])
    expect((await ready()).status).toBe(200)

    // 연결을 모두 끊고 새 연결도 받지 않는다.
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await rows(
      db,
      `DO $$ BEGIN EXECUTE format('ALTER DATABASE %I CONNECTION LIMIT 0', current_database()); END $$;
       SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()`,
    )
    const started = Date.now()
    expect(await ready()).toMatchObject({ status: 503, body: { checks: { db: 'failed', migrations: 'failed' } } })
    expect(Date.now() - started).toBeLessThan(3_000)
    expect((await app.request('/health')).status).toBe(200)
    vi.restoreAllMocks()
  })

  it('/ready answers while every connection of the request pool is busy', async () => {
    const db = await serverDb()
    const app = bareApp(config, db)
    const busy = Array.from({ length: 5 }, () => db.pg.pool.query('SELECT pg_sleep(1)'))
    const started = Date.now()
    expect((await app.request('/ready')).status).toBe(200)
    expect(Date.now() - started).toBeLessThan(900)
    await Promise.all(busy)
  })

  it('/api/config shows only the public values', async () => {
    const res = await bareApp(config).request('/api/config')
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.json()).toEqual({
      deploymentMode: 'selfhost',
      publicUrl: 'https://stamp.example.com',
      auth: { setup: { required: false }, methods: ['password'], secondFactors: [], singleAccount: false },
    })
  })

  it('every answer carries a request id, and a bad one is replaced', async () => {
    const app = bareApp(config)
    for (const path of ['/health', '/api/v1/health', '/api/v1/nope', '/llms.txt']) {
      expect((await app.request(path)).headers.get('x-request-id'), path).toMatch(/\S{8,}/)
    }
    const kept = await app.request('/health', { headers: { 'x-request-id': 'req-12345678' } })
    expect(kept.headers.get('x-request-id')).toBe('req-12345678')
    const replaced = await app.request('/health', { headers: { 'x-request-id': 'a b<script>' } })
    expect(replaced.headers.get('x-request-id')).not.toContain('<')
  })

  it('old addresses keep their error shape', async () => {
    const app = bareApp(config)
    const missing = await app.request('/api/v1/nope')
    expect(missing.status).toBe(404)
    expect(missing.headers.get('content-type')).toContain('application/json')
    expect(await missing.json()).toEqual({ error: { code: 'not_found', message: '없는 경로입니다: GET /api/v1/nope' } })
    // DB 를 쓰면 던지는 앱이라 토큰을 확인하다가 500 이 난다.
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const broken = await app.request('/api/v1/projects', { headers: { Authorization: 'Bearer x' } })
    expect(broken.status).toBe(500)
    expect(await broken.json()).toEqual({ error: { code: 'internal', message: '서버에 문제가 생겼습니다. 다시 시도하세요' } })
    vi.restoreAllMocks()
  })
})
