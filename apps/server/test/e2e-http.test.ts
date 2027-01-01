import { chmodSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sha256Hex } from '@mintage/core'
import type { ConfigSaveResponse, JobsResponse, OutputInfo } from '@mintage/core'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { start, type Running } from '../src/main.ts'
import { createTestDb, testDb } from './pg.ts'
import { SECRET } from './env.ts'

vi.mock('@hono/node-server', () => import('./loopback.ts'))

const FIXTURES = new URL('../../../packages/core/test/fixtures/', import.meta.url)
const fixture = (path: string): Uint8Array<ArrayBuffer> => new Uint8Array(readFileSync(new URL(path, FIXTURES)))
const projectConfig = readFileSync(new URL('project-config.example.json', FIXTURES), 'utf8')

const ADMIN = 'e'.repeat(32)
const P = 'tote-notes'
const LOGO = fixture('images/logo.svg')
const SCREEN = fixture('images/screen-portrait.png')

let server: Running
let database: Awaited<ReturnType<typeof createTestDb>>
let push: string

function call(method: string, path: string, body?: BodyInit, token = push, headers: Record<string, string> = {}): Promise<Response> {
  return fetch(new URL(path, server.url), { method, body, headers: { Authorization: `Bearer ${token}`, ...headers } })
}

async function uploadSources(): Promise<void> {
  const uploads: [string, string | undefined, Uint8Array<ArrayBuffer>][] = [
    ['logo', undefined, LOGO],
    ['screen-home', 'ko', SCREEN],
    ['screen-home', 'en', SCREEN],
    ['screen-list', 'ko', SCREEN],
    ['screen-list', 'en', SCREEN],
  ]
  for (const [slot, locale, bytes] of uploads) {
    const query = locale ? `?locale=${locale}` : ''
    const res = await call('PUT', `/api/v1/projects/${P}/sources/${slot}${query}`, bytes)
    expect([200, 201]).toContain(res.status)
  }
}

/** 현재 판 위에 같은 설정을 저장한다(ETag 로 받은 판을 If-Match 로 돌려준다). */
async function saveConfig(): Promise<ConfigSaveResponse> {
  const got = await call('GET', `/api/v1/projects/${P}/config`)
  expect(got.status).toBe(200)
  const res = await call('PUT', `/api/v1/projects/${P}/config`, projectConfig, push, {
    'content-type': 'application/json',
    'If-Match': got.headers.get('etag')!,
  })
  expect(res.status).toBe(200)
  return (await res.json()) as ConfigSaveResponse
}

beforeAll(async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'mintage-e2e-'))
  // 포트 0: 운영체제가 빈 포트를 고른다. 실제 HTTP 로 main 의 기동 경로를 그대로 지난다.
  database = await createTestDb('roles', { admin: ADMIN })
  server = await start(
    {
      AUTH_SECRET: SECRET,
      PUBLIC_URL: 'https://stamp.example.com',
      MINTAGE_DATA_DIR: dataDir,
      DATABASE_URL: database.appUrl,
    },
    { port: 0 },
  )
})

afterAll(async () => {
  await server?.close()
  await database?.drop()
})

describe('startup', () => {
  it('refuses a web dir without index.html', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mintage-noweb-'))
    const env = {
      AUTH_SECRET: SECRET,
      PUBLIC_URL: 'https://stamp.example.com',
      MINTAGE_DATA_DIR: dir,
      MINTAGE_WEB_DIR: dir,
      DATABASE_URL: database.appUrl,
    }
    await expect(start(env, { port: 0 }).then((s) => s.close())).rejects.toThrow(/MINTAGE_WEB_DIR/)
  })
})

describe('HTTP end to end', () => {
  it('health and llms.txt are open', async () => {
    const health = await fetch(new URL('/api/v1/health', server.url))
    expect(health.status).toBe(200)
    expect(await health.json()).toMatchObject({ ok: true, api: 1 })
    const root = await fetch(new URL('/', server.url), { headers: { Accept: 'text/markdown, text/html, */*' } })
    expect((await root.text()).split('\n')[0]).toBe('# mintage-stamp')
  })

  it('issues a push token, generates every output and does not requeue unchanged input', async () => {
    const issued = await call('POST', '/api/v1/tokens', JSON.stringify({ name: 'ci', scope: 'push' }), ADMIN, {
      'content-type': 'application/json',
    })
    expect(issued.status).toBe(201)
    push = ((await issued.json()) as { token: string }).token

    expect((await call('PUT', `/api/v1/projects/${P}`)).status).toBe(200)
    await uploadSources()
    const first = await saveConfig()
    expect(first.queued).toBeGreaterThan(0)
    expect(first.failed).toBe(0)

    const jobs = await call('GET', `/api/v1/projects/${P}/jobs?wait=60`)
    expect(jobs.status).toBe(200)
    expect((await jobs.json()) as JobsResponse).toEqual({ pending: 0, failed: [], done: true })

    const list = (await (await call('GET', `/api/v1/projects/${P}/outputs`)).json()) as OutputInfo[]
    expect(list.length).toBe(first.outputs)
    for (const out of list) {
      expect(out.status, out.id).toBe('done')
      expect(out.files.length, out.id).toBeGreaterThan(0)
      for (const file of out.files) {
        const res = await call(
          'GET',
          `/api/v1/projects/${P}/outputs/${encodeURIComponent(out.id)}/files?name=${encodeURIComponent(file.name)}`,
        )
        expect(res.status, file.name).toBe(200)
        const bytes = new Uint8Array(await res.arrayBuffer())
        expect(bytes.length, file.name).toBe(file.size)
        expect(sha256Hex(bytes), file.name).toBe(file.hash)
      }
    }

    await uploadSources()
    const second = await saveConfig()
    expect(second).toMatchObject({ version: first.version + 1, outputs: first.outputs, queued: 0, failed: 0, removed: 0 })
  }, 120_000)
})

describe('start', () => {
  it('names the data directory when it is not writable', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'mintage-ro-'))
    chmodSync(dataDir, 0o555)
    const env = {
      AUTH_SECRET: SECRET,
      PUBLIC_URL: 'https://stamp.example.com',
      MINTAGE_DATA_DIR: dataDir,
      DATABASE_URL: database.appUrl,
    }
    await expect(start(env, { port: 0 })).rejects.toThrow(`MINTAGE_DATA_DIR: ${dataDir}에 쓸 수 없습니다`)
  })
})

describe('shutdown', () => {
  it('close releases an open jobs?wait=60 promptly', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'mintage-stop-'))
    // 작업 하나에 300ms — 대기가 풀리지 않으면 60초를 기다리게 된다.
    const slow = async () => {
      await new Promise((r) => setTimeout(r, 300))
      return [{ name: 'x.png', bytes: new Uint8Array([1]), contentType: 'image/png' }]
    }
    const env = {
      AUTH_SECRET: SECRET,
      PUBLIC_URL: 'https://stamp.example.com',
      MINTAGE_DATA_DIR: dataDir,
      MINTAGE_WORKERS: '1',
      DATABASE_URL: (await testDb('roles', { admin: ADMIN })).appUrl,
    }
    const s = await start(env, { port: 0, generate: slow })
    const send = (method: string, path: string, body?: BodyInit, headers: Record<string, string> = {}) =>
      fetch(new URL(path, s.url), { method, body, headers: { Authorization: `Bearer ${ADMIN}`, ...headers } })

    expect((await send('PUT', `/api/v1/projects/${P}`)).status).toBe(200)
    expect((await send('PUT', `/api/v1/projects/${P}/sources/logo`, LOGO)).status).toBe(201)
    const pushed = await send('PUT', `/api/v1/projects/${P}/config`, projectConfig, {
      'content-type': 'application/json',
      'If-Match': '"v1"',
    })
    expect(((await pushed.json()) as ConfigSaveResponse).queued).toBeGreaterThan(1)

    const t = Date.now()
    const waiting = send('GET', `/api/v1/projects/${P}/jobs?wait=60`)
    await new Promise((r) => setTimeout(r, 100))
    const closing = s.close()
    const res = await waiting
    // 대기는 곧바로 풀리고, 종료도 도는 작업 하나(300ms)를 기다리는 만큼만 걸린다.
    expect(Date.now() - t).toBeLessThan(1000)
    await closing
    expect(Date.now() - t).toBeLessThan(2000)
    expect(res.status).toBe(200)
    expect(((await res.json()) as JobsResponse).done).toBe(false)
  })
})
