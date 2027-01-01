import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ApiError, AssetInfo, FontInfo } from '@mintage/core'
import { describe, expect, it } from 'vitest'
import { createApp } from '../src/app.ts'
import { BlobStorage } from '../src/blobs.ts'
import { loadConfig } from '../src/config.ts'
import { JobQueue } from '../src/worker.ts'
import { serverDb } from './pg.ts'
import { SECRET } from './env.ts'

const FIXTURES = new URL('../../../packages/core/test/fixtures/', import.meta.url)
const fixture = (path: string): Uint8Array<ArrayBuffer> => new Uint8Array(readFileSync(new URL(path, FIXTURES)))
const PNG = fixture('images/logo.png')
const SVG = fixture('images/logo.svg')
const WOFF = fixture('fonts/inter-latin-400-normal.woff')

const ADMIN = 'a'.repeat(32)
const P = 'tote-notes'
const OTHER = 'aaa-other'
const sha256 = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')

async function setup() {
  const config = loadConfig({ AUTH_SECRET: SECRET, PUBLIC_URL: 'https://stamp.example.com' })
  const db = await serverDb({ admin: ADMIN })
  const blobs = new BlobStorage(mkdtempSync(join(tmpdir(), 'mintage-assets-')))
  const queue = new JobQueue({ db, blobs, concurrency: 1 })
  const app = createApp({ config, db, blobs, queue })
  const send = (method: string, path: string, opts: { token?: string; body?: BodyInit; headers?: Record<string, string> } = {}) =>
    app.request(path, { method, body: opts.body, headers: { Authorization: `Bearer ${opts.token ?? ADMIN}`, ...opts.headers } })
  const issue = async (scope: 'read' | 'push', project?: string): Promise<string> => {
    const res = await send('POST', '/api/v1/tokens', {
      body: JSON.stringify({ name: `${scope}-${project ?? 'all'}`, scope, project }),
      headers: { 'content-type': 'application/json' },
    })
    expect(res.status).toBe(201)
    return ((await res.json()) as { token: string }).token
  }
  return { app, db, send, issue }
}

async function withProjects() {
  const env = await setup()
  expect((await env.send('PUT', `/api/v1/projects/${P}`)).status).toBe(200)
  expect((await env.send('PUT', `/api/v1/projects/${OTHER}`)).status).toBe(200)
  return env
}

const ASSETS = `/api/v1/projects/${P}/assets`

describe('assets', () => {
  it('asset upload dedupes by hash', async () => {
    const env = await withProjects()
    const push = await env.issue('push', P)
    const first = await env.send('PUT', ASSETS, { body: PNG, token: push })
    expect(first.status).toBe(201)
    const info = (await first.json()) as AssetInfo
    expect(info).toEqual({ hash: sha256(PNG), contentType: 'image/png', size: PNG.byteLength, createdAt: expect.any(String), usedBy: [] })

    const again = await env.send('PUT', ASSETS, { body: PNG, token: push })
    expect(again.status).toBe(200)
    expect(((await again.json()) as AssetInfo).hash).toBe(info.hash)

    // 이미지가 아니면 415.
    const bad = await env.send('PUT', ASSETS, { body: new TextEncoder().encode('hello'), token: push })
    expect(bad.status).toBe(415)
    // read 토큰은 올릴 수 없다.
    expect((await env.send('PUT', ASSETS, { body: PNG, token: await env.issue('read', P) })).status).toBe(403)

    const list = (await (await env.send('GET', ASSETS, { token: await env.issue('read', P) })).json()) as AssetInfo[]
    expect(list.map((a) => a.hash)).toEqual([info.hash])

    // 템플릿이 그 자산을 쓰면 usedBy 에 템플릿 이름이 든다.
    const doc = { size: [100, 100], layers: [{ type: 'image', asset: info.hash, x: 0, y: 0, w: 10, h: 10 }] }
    const saved = await env.send('PUT', `/api/v1/projects/${P}/templates/badge`, {
      body: JSON.stringify(doc),
      headers: { 'content-type': 'application/json', 'If-None-Match': '*' },
    })
    expect(saved.status, await saved.clone().text()).toBe(201)
    const after = (await (await env.send('GET', ASSETS)).json()) as AssetInfo[]
    expect(after[0]!.usedBy).toEqual(['badge'])
  })

  it('asset svg served as attachment via project blob', async () => {
    const env = await withProjects()
    const res = await env.send('PUT', ASSETS, { body: SVG })
    expect(res.status).toBe(201)
    const { hash, contentType } = (await res.json()) as AssetInfo
    expect(contentType).toBe('image/svg+xml')
    const blob = await env.send('GET', `/api/v1/projects/${P}/blobs/${hash}`, { token: await env.issue('read', P) })
    expect(blob.status).toBe(200)
    expect(blob.headers.get('content-type')).toBe('image/svg+xml')
    expect(blob.headers.get('content-disposition')).toBe('attachment')
    expect(blob.headers.get('content-security-policy')).toContain('sandbox')
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(SVG)
  })

  it('project token cannot read other project asset', async () => {
    const env = await withProjects()
    const { hash } = (await (await env.send('PUT', ASSETS, { body: PNG })).json()) as AssetInfo
    // 다른 프로젝트 경로로는 그 해시가 그 프로젝트 것이 아니라 404, 다른 프로젝트 토큰으로는 403.
    expect((await env.send('GET', `/api/v1/projects/${OTHER}/blobs/${hash}`, { token: await env.issue('read', OTHER) })).status).toBe(404)
    expect((await env.send('GET', `/api/v1/projects/${P}/blobs/${hash}`, { token: await env.issue('read', OTHER) })).status).toBe(403)
    expect((await env.send('GET', `/api/v1/projects/${P}/assets`, { token: await env.issue('read', OTHER) })).status).toBe(403)
    expect(await (await env.send('GET', `/api/v1/projects/${OTHER}/assets`)).json()).toEqual([])
  })
})

describe('font files', () => {
  it('font file route serves bundled font', async () => {
    const env = await withProjects()
    const token = await env.issue('read', OTHER)
    const fonts = (await (await env.send('GET', '/api/v1/fonts', { token })).json()) as FontInfo[]
    const bundled = fonts.find((f) => f.builtin)!
    expect(bundled.hash).toMatch(/^[0-9a-f]{64}$/)
    const res = await env.send('GET', `/api/v1/fonts/${bundled.hash}/file`, { token })
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('font/otf')
    expect(res.headers.get('cache-control')).toBe('private, max-age=31536000, immutable')
    expect(sha256(new Uint8Array(await res.arrayBuffer()))).toBe(bundled.hash)
  })

  it('font file route serves uploaded font', async () => {
    const env = await withProjects()
    const up = await env.send('PUT', '/api/v1/fonts/Inter', { body: WOFF })
    expect(up.status).toBe(200)
    const { hash } = (await up.json()) as { hash: string }
    const res = await env.send('GET', `/api/v1/fonts/${hash}/file`, { token: await env.issue('read', P) })
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('font/woff')
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(WOFF)

    const missing = await env.send('GET', `/api/v1/fonts/${'e'.repeat(64)}/file`)
    expect(missing.status).toBe(404)
    expect(((await missing.json()) as ApiError).error.code).toBe('not_found')
    expect((await env.send('GET', '/api/v1/fonts/nothex/file')).status).toBe(400)
  })
})
