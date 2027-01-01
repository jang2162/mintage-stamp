import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { createApp } from '../src/app.ts'
import { BlobStorage } from '../src/blobs.ts'
import { loadConfig } from '../src/config.ts'
import { start } from '../src/main.ts'
import { migrate } from '../src/pg/migrate.ts'
import type { JobQueueDeps } from '../src/worker.ts'
import { JobQueue } from '../src/worker.ts'
import { fixtureDir } from './fixture-data.ts'
import { ownerPg, rows, serverDb, superPool, testDb } from './pg.ts'
import { SECRET } from './env.ts'

vi.mock('@hono/node-server', () => import('./loopback.ts'))

const ADMIN = 'c'.repeat(32)
const P = 'demo'
const PNG = readFileSync(new URL('../../../packages/core/test/fixtures/images/logo.png', import.meta.url))
const card = (title: string) => ({ locales: ['en'], profiles: { card: { preset: 'custom/card', vars: { title } } } })
const PRESET = {
  title: 'Card',
  localized: false,
  outputs: [{ name: 'card', width: 600, height: 300, format: 'png', alpha: true }],
  defaultTemplate: 'builtin/og-basic',
}
const FAVICON = { locales: ['en'], profiles: { f: { preset: 'favicon', sources: { icon: 'logo' } } } }

async function setup(generate?: JobQueueDeps['generate']) {
  const config = loadConfig({ AUTH_SECRET: SECRET, PUBLIC_URL: 'https://stamp.example.com' })
  const db = await serverDb({ admin: ADMIN })
  const blobs = new BlobStorage(mkdtempSync(join(tmpdir(), 'mintage-concurrency-')))
  const queue = new JobQueue({ db, blobs, concurrency: 2, generate })
  onTestFinished(() => queue.stop())
  const app = createApp({ config, db, blobs, queue })
  const send = async (method: string, path: string, body?: BodyInit, headers: Record<string, string> = {}) =>
    app.request(`/api/v1${path}`, { method, body, headers: { Authorization: `Bearer ${ADMIN}`, ...headers } })
  const json = (method: string, path: string, body: unknown, headers: Record<string, string> = {}) =>
    send(method, path, JSON.stringify(body), { 'content-type': 'application/json', ...headers })
  expect((await send('PUT', `/projects/${P}`)).status).toBe(200)
  return { db, queue, send, json }
}

const statuses = (responses: Response[]) => responses.map((r) => r.status).sort()

describe('requests that arrive together', () => {
  it('only one of the saves of the same version wins', async () => {
    const { db, json } = await setup()
    const save = (title: string) =>
      json(
        'PUT',
        `/projects/${P}/config`,
        { locales: ['en'], profiles: { f: { preset: 'favicon', vars: { title } } } },
        { 'If-Match': '"v1"' },
      )
    const results = await Promise.all(Array.from({ length: 8 }, (_, i) => save(`t${i}`)))
    expect(statuses(results)).toEqual([200, ...Array<number>(7).fill(412)])
    expect(await rows(db, 'SELECT max(version) AS v FROM project_configs')).toEqual([{ v: 2 }])
  })

  it('a preset is never deleted under a config that starts using it', async () => {
    const { json, send, db } = await setup()
    const outcomes = new Set<string>()
    for (let i = 0; i < 12; i++) {
      const created = await json('PUT', '/presets/custom/card', PRESET, { 'If-None-Match': '*' })
      expect(created.status, await created.clone().text()).toBe(201)
      const { version } = (await (await send('GET', `/projects/${P}/config`)).json()) as { version: number }
      const calls = [
        () => json('PUT', `/projects/${P}/config`, card(`t${i}`), { 'If-Match': `"v${version}"` }),
        () => send('DELETE', '/presets/custom/card', undefined, { 'If-Match': '"v1"' }),
      ]
      if (i % 2) calls.reverse()
      const done = await Promise.all(calls.map((call) => call()))
      const [saved, removed] = i % 2 ? [done[1]!.status, done[0]!.status] : [done[0]!.status, done[1]!.status]
      // 저장이 먼저면 프리셋이 남고(409), 지우기가 먼저면 저장이 거절된다(422). 둘 다 되는 일은 없다.
      expect(['200/409', '422/204'], `${saved}/${removed}`).toContain(`${saved}/${removed}`)
      outcomes.add(`${saved}/${removed}`)
      if (saved === 200) {
        const empty = await json('PUT', `/projects/${P}/config`, { locales: ['en'], profiles: {} }, { 'If-Match': `"v${version + 1}"` })
        expect(empty.status).toBe(200)
        expect((await send('DELETE', '/presets/custom/card', undefined, { 'If-Match': '"v1"' })).status).toBe(204)
      }
    }
    expect(outcomes.size).toBeGreaterThan(0)
    expect(await rows(db, 'SELECT count(*) AS n FROM custom_presets')).toEqual([{ n: 0 }])
  }, 30_000)

  it('far more requests than connections finish without waiting on each other', async () => {
    const { send, json, db } = await setup()
    const calls = Array.from({ length: 60 }, (_, i) => {
      if (i % 4 === 0) return send('PUT', `/projects/${P}/sources/slot-${i}`, PNG)
      if (i % 4 === 1) return json('PUT', `/presets/custom/p${i}`, PRESET, { 'If-None-Match': '*' })
      if (i % 4 === 2) return send('PUT', `/projects/p${i}`)
      return send('GET', `/projects`)
    })
    expect(new Set(statuses(await Promise.all(calls)))).toEqual(new Set([200, 201]))
    expect(await rows(db, 'SELECT count(*) AS n FROM sources')).toEqual([{ n: 15 }])
  })

  it('long waits for jobs hold no connection', async () => {
    const { send, queue } = await setup()
    await send('PUT', `/projects/${P}/sources/logo`, PNG)
    const saved = await send('PUT', `/projects/${P}/config`, JSON.stringify(FAVICON), {
      'content-type': 'application/json',
      'If-Match': '"v1"',
    })
    expect(((await saved.json()) as { queued: number }).queued).toBe(1)
    // 풀(5개)보다 많은 대기가 있어도 다른 요청이 답을 받는다.
    const waits = Array.from({ length: 12 }, () => send('GET', `/projects/${P}/jobs?wait=20`))
    await new Promise((r) => setTimeout(r, 100))
    expect((await send('GET', `/projects/${P}`)).status).toBe(200)
    await queue.start()
    for (const res of await Promise.all(waits)) expect(await res.json()).toMatchObject({ done: true })
  }, 20_000)
})

describe('interrupted work', () => {
  it('a job whose result was lost with the connection runs again', async () => {
    let calls = 0
    const { db, send, queue } = await setup(async () => {
      // 그리는 동안 DB 가 끊긴다. 되돌릴 작업으로 보이게 시작 시각도 앞당긴다.
      if (calls++ === 0) {
        await rows(db, `UPDATE jobs SET started_at = now() - interval '2 minutes'`)
        await rows(db, 'ALTER TABLE outputs RENAME TO outputs_gone')
      }
      return [{ name: 'x.png', bytes: new Uint8Array([calls]), contentType: 'image/png' }]
    })
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    onTestFinished(() => void vi.restoreAllMocks())
    await send('PUT', `/projects/${P}/sources/logo`, PNG)
    const body = JSON.stringify(FAVICON)
    await send('PUT', `/projects/${P}/config`, body, { 'content-type': 'application/json', 'If-Match': '"v1"' })
    await queue.start()
    await vi.waitFor(() => expect(errors).toHaveBeenCalled(), { timeout: 5_000 })
    await rows(db, 'ALTER TABLE outputs_gone RENAME TO outputs')
    expect(await rows(db, 'SELECT status FROM jobs')).toEqual([{ status: 'running' }])
    const waited = (await (await send('GET', `/projects/${P}/jobs?wait=15`)).json()) as { done: boolean }
    expect(waited.done).toBe(true)
    expect(await rows(db, 'SELECT status, attempts FROM jobs')).toEqual([{ status: 'done', attempts: 2 }])
  }, 30_000)
})

describe('first start after moving from SQLite', () => {
  it.each(['clean', 'killed'] as const)('adds no job (%s)', async (variant) => {
    const target = await testDb()
    const dataDir = fixtureDir(variant)
    await migrate(ownerPg(target, dataDir), dataDir, () => undefined)
    const pool = superPool(target)
    const read = async () => ({
      jobs: (await pool.query('SELECT count(*)::int AS n, max(id)::int AS last FROM jobs')).rows[0],
      superseded: (await pool.query(`SELECT count(*)::int AS n FROM jobs WHERE status = 'superseded'`)).rows[0],
      outputs: (await pool.query('SELECT project, id, fingerprint FROM outputs ORDER BY 1, 2')).rows,
    })
    const before = await read()
    expect(before.jobs.n).toBeGreaterThan(0)
    expect(before.outputs.length).toBeGreaterThan(0)
    vi.spyOn(console, 'log').mockImplementation(() => {})
    onTestFinished(() => void vi.restoreAllMocks())
    const env = {
      AUTH_SECRET: SECRET,
      PUBLIC_URL: 'https://stamp.example.com',
      MINTAGE_DATA_DIR: dataDir,
      DATABASE_URL: target.appUrl,
    }
    const server = await start(env, { port: 0, generate: async () => [] })
    expect(await read()).toEqual(before)
    await server.close()
  })
})
