import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { builtinPresets, expandProject, formatPresetTable, outputKeyId, parseProjectConfig } from '@mintage/core'
import type { JobsResponse, OutputInfo, Preset } from '@mintage/core'
import { DEFAULT_ORG_ID } from '@sillplate/config'
import { describe, expect, it } from 'vitest'
import { createApp } from '../src/app.ts'
import { BlobStorage } from '../src/blobs.ts'
import { loadConfig } from '../src/config.ts'
import * as reconcileModule from '../src/reconcile.ts'
import * as outputsTx from '../src/repo/outputs.ts'
import { JobQueue } from '../src/worker.ts'
import { onDb, serverDb } from './pg.ts'
import { SECRET } from './env.ts'
const outputs = onDb(outputsTx)
const { loadProjectTemplates, sourceIndex } = onDb(reconcileModule)

const FIXTURES = new URL('../../../packages/core/test/fixtures/', import.meta.url)
const fixture = (path: string): Uint8Array<ArrayBuffer> => new Uint8Array(readFileSync(new URL(path, FIXTURES)))
const exampleConfig = (): Record<string, any> => JSON.parse(readFileSync(new URL('project-config.example.json', FIXTURES), 'utf8'))

const ADMIN = 'a'.repeat(32)
const P = 'tote-notes'
const PNG = fixture('images/logo.png')
const GENERATED = new TextEncoder().encode('generated-bytes')

async function setup() {
  const config = loadConfig({ AUTH_SECRET: SECRET, PUBLIC_URL: 'https://stamp.example.com' })
  const db = await serverDb({ admin: ADMIN })
  const blobs = new BlobStorage(mkdtempSync(join(tmpdir(), 'mintage-read-')))
  const queue = new JobQueue({
    db,
    blobs,
    concurrency: 2,
    generate: async () => [{ name: 'out.png', bytes: GENERATED, contentType: 'image/png' }],
  })
  const app = createApp({ config, db, blobs, queue })
  const get = (path: string) => app.request(path, { headers: { Authorization: `Bearer ${ADMIN}` } })
  const send = (method: string, path: string, body?: BodyInit, headers: Record<string, string> = {}) =>
    app.request(path, { method, body, headers: { Authorization: `Bearer ${ADMIN}`, ...headers } })
  return { app, db, blobs, queue, get, send }
}

async function withOutputs() {
  const env = await setup()
  expect((await env.send('PUT', `/api/v1/projects/${P}`)).status).toBe(200)
  const saved = await env.send('PUT', `/api/v1/projects/${P}/config`, JSON.stringify(exampleConfig()), {
    'content-type': 'application/json',
    'If-Match': '"v1"',
  })
  expect(saved.status).toBe(200)
  expect((await env.send('PUT', `/api/v1/projects/${P}/sources/logo`, PNG)).status).toBe(201)
  return env
}

describe('jobs wait', () => {
  it('wait returns early and on timeout', async () => {
    const env = await withOutputs()
    const pending = (await outputs.list(env.db, P)).filter((o) => o.status === 'pending').length
    expect(pending).toBeGreaterThan(0)

    // 큐가 멈춘 채로 1초: 시간이 다 되어 done: false
    let t = Date.now()
    const slow = await env.get(`/api/v1/projects/${P}/jobs?wait=1`)
    const elapsed = Date.now() - t
    expect(slow.status).toBe(200)
    expect(((await slow.json()) as JobsResponse).done).toBe(false)
    expect(elapsed).toBeGreaterThanOrEqual(900)
    expect(elapsed).toBeLessThan(2500)

    // 대기 중에 작업이 끝나면 5초를 채우지 않고 돌려준다
    t = Date.now()
    const waiting = env.get(`/api/v1/projects/${P}/jobs?wait=5`)
    await env.queue.start()
    await env.queue.drain()
    const res = await waiting
    expect(Date.now() - t).toBeLessThan(4000)
    const body = (await res.json()) as JobsResponse
    expect(body.done).toBe(true)
    expect(body.pending).toBe(0)
    await env.queue.stop()
  })

  it('stopping the queue releases open waits at once', async () => {
    const env = await withOutputs()
    // 시작하지 않은 큐: 작업이 끝나지 않으므로 60초를 다 기다릴 대기다.
    const t = Date.now()
    const waiting = env.get(`/api/v1/projects/${P}/jobs?wait=60`)
    await new Promise((r) => setTimeout(r, 50))
    await env.queue.stop()
    const res = await waiting
    expect(Date.now() - t).toBeLessThan(1000)
    expect(res.status).toBe(200)
    expect(((await res.json()) as JobsResponse).done).toBe(false)

    // 멈춘 뒤에 들어온 대기는 기다리지 않는다.
    const after = Date.now()
    expect((await env.get(`/api/v1/projects/${P}/jobs?wait=60`)).status).toBe(200)
    expect(Date.now() - after).toBeLessThan(1000)
  })

  it('failed outputs reported separately', async () => {
    const env = await withOutputs()
    const rows = await outputs.list(env.db, P)
    const [first, ...rest] = rows
    await outputs.upsert(env.db, { ...first!, status: 'failed', error: 'boom' })
    for (const r of rest) await outputs.upsert(env.db, { ...r, status: 'done' })
    const body = (await (await env.get(`/api/v1/projects/${P}/jobs`)).json()) as JobsResponse
    expect(body).toEqual({ pending: 0, failed: [{ outputId: first!.id, error: 'boom' }], done: true })
  })

  it('rejects bad wait and unknown project', async () => {
    const env = await withOutputs()
    expect((await env.get(`/api/v1/projects/${P}/jobs?wait=61`)).status).toBe(400)
    expect((await env.get(`/api/v1/projects/${P}/jobs?wait=abc`)).status).toBe(400)
    expect((await env.get(`/api/v1/projects/nope/jobs`)).status).toBe(404)
  })
})

describe('outputs', () => {
  it('outputs list matches expansion', async () => {
    const env = await withOutputs()
    const config = parseProjectConfig(exampleConfig(), builtinPresets, { templateNames: [] })
    const expanded = expandProject(config, await sourceIndex(env.db, P), {
      presets: builtinPresets,
      templates: (await loadProjectTemplates(env.db, env.blobs.forOrg(DEFAULT_ORG_ID), P)).templates,
      fontHashes: [],
    })
    const list = (await (await env.get(`/api/v1/projects/${P}/outputs`)).json()) as OutputInfo[]
    expect(list.map((o) => o.id)).toEqual(expanded.map((e) => outputKeyId(e.key)).sort())
    expect(list.map((o) => o.id)).toEqual(list.map((o) => o.id).sort())
  })

  it('outputs carry what the client needs to resolve paths', async () => {
    const env = await withOutputs()
    const list = (await (await env.get(`/api/v1/projects/${P}/outputs`)).json()) as OutputInfo[]
    const byId = (id: string) => list.find((o) => o.id === id)!
    expect(byId('favicon/-/-/-')).toMatchObject({ bundle: true, localeDir: null, format: null })
    expect(byId('readme-banner/-/-/en')).toMatchObject({ bundle: false, localeDir: 'en', format: 'png' })
    // appstore 의 localeMap 이 적용된 디렉터리 이름이다. 전개에 실패한 행(원본 없음)도 같은 값을 낸다.
    const appstore = byId('appstore/home/iphone-6.9/en')
    expect(appstore.status).toBe('failed')
    expect(appstore).toMatchObject({ bundle: false, localeDir: 'en-US', format: 'png' })
  })

  it('download returns stored bytes with etag', async () => {
    const env = await withOutputs()
    await env.queue.start()
    await env.queue.drain()
    const list = (await (await env.get(`/api/v1/projects/${P}/outputs`)).json()) as OutputInfo[]
    const done = list.find((o) => o.status === 'done')!
    const file = done.files[0]!
    expect(file.name).toBe('out.png')
    const base = `/api/v1/projects/${P}/outputs/${encodeURIComponent(done.id)}/files`
    const url = `${base}?name=${encodeURIComponent(file.name)}`
    const res = await env.get(url)
    expect(res.status).toBe(200)
    const bytes = new Uint8Array(await res.arrayBuffer())
    const sha = createHash('sha256').update(bytes).digest('hex')
    expect(res.headers.get('etag')).toBe(`"${sha}"`)
    expect(sha).toBe(file.hash)
    expect(res.headers.get('content-type')).toBe(file.contentType)
    expect(res.headers.get('cache-control')).toBe('no-store')

    const blob = await env.get(`/api/v1/blobs/${file.hash}`)
    expect(blob.status).toBe(200)
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(bytes)

    expect((await env.get(`/api/v1/blobs/${'0'.repeat(64)}`)).status).toBe(404)
    expect((await env.get(`/api/v1/blobs/not-a-hash`)).status).toBe(404)
    expect((await env.get(`${url}x`)).status).toBe(404)
    expect((await env.get(base)).status).toBe(400)
    // 옛 ?path= 쿼리는 받지 않는다.
    expect((await env.get(`${base}?path=${encodeURIComponent(file.name)}`)).status).toBe(400)
    expect((await env.get(`/api/v1/projects/${P}/outputs/${encodeURIComponent('no/-/-/-')}/files?name=a`)).status).toBe(404)
    await env.queue.stop()
  })
})

describe('outputs filesFingerprint', () => {
  it('pairs files with the fingerprint that produced them', async () => {
    const env = await withOutputs()
    // 원본이 없는 산출물은 전개 오류로 failed(지문 '')다. 만들어지는 것만 본다.
    const listOutputs = async () =>
      ((await (await env.get(`/api/v1/projects/${P}/outputs`)).json()) as OutputInfo[]).filter((o) => o.fingerprint !== '')
    const first = await listOutputs()
    expect(first.length).toBeGreaterThan(0)
    expect(first.every((o) => o.status === 'pending' && o.filesFingerprint === null)).toBe(true)
    await env.queue.start()
    await env.queue.drain()
    await env.queue.stop()
    const done = await listOutputs()
    expect(done.every((o) => o.status === 'done' && o.filesFingerprint === o.fingerprint)).toBe(true)

    // 원본이 바뀌면 pending 행은 새 지문과 옛 files·옛 filesFingerprint 를 함께 내보낸다.
    expect((await env.send('PUT', `/api/v1/projects/${P}/sources/logo`, fixture('images/wide.png'))).status).toBe(201)
    const after = await listOutputs()
    const changed = after.filter((o) => o.status === 'pending')
    expect(changed.length).toBeGreaterThan(0)
    for (const o of changed) {
      const prev = done.find((d) => d.id === o.id)!
      expect(o.fingerprint).not.toBe(prev.fingerprint)
      expect(o.files).toEqual(prev.files)
      expect(o.filesFingerprint).toBe(prev.fingerprint)
    }
  })
})

describe('presets', () => {
  it('lists presets as json and table', async () => {
    const env = await setup()
    const list = (await (await env.get('/api/v1/presets')).json()) as Preset[]
    // 사용자 프리셋이 없으면 내장 목록에 builtin·usedBy 만 붙는다.
    expect(list).toEqual(builtinPresets.list().map((p) => ({ ...p, builtin: true, usedBy: [] })))
    const table = await env.get('/api/v1/presets?format=table')
    expect(table.headers.get('content-type')).toContain('text/plain')
    expect(await table.text()).toBe(formatPresetTable(builtinPresets.list()))
  })

  it('needs a token', async () => {
    const env = await setup()
    expect((await env.app.request('/api/v1/presets')).status).toBe(401)
  })
})
