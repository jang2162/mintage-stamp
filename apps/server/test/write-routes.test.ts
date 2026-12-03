import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { builtinTemplates } from '@mintage/core'
import type { ApiError, ManifestPushResponse, SourceInfo } from '@mintage/core'
import { describe, expect, it, vi } from 'vitest'
import { createApp } from '../src/app.ts'
import { BlobStore } from '../src/blobs.ts'
import { loadConfig } from '../src/config.ts'
import { openDb } from '../src/db.ts'
import type { Db } from '../src/db.ts'
import * as fontsRepo from '../src/repo/fonts.ts'
import * as outputs from '../src/repo/outputs.ts'
import { sniffImage } from '../src/sniff.ts'
import { JobQueue } from '../src/worker.ts'

const FIXTURES = new URL('../../../packages/core/test/fixtures/', import.meta.url)
const fixture = (path: string): Uint8Array<ArrayBuffer> => new Uint8Array(readFileSync(new URL(path, FIXTURES)))
const exampleManifest = (): Record<string, any> => JSON.parse(readFileSync(new URL('manifest.example.json', FIXTURES), 'utf8'))

const ADMIN = 'a'.repeat(32)
const P = 'tote-notes'
const PNG = fixture('images/logo.png')
const SVG = fixture('images/logo.svg')
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01])

type App = ReturnType<typeof createApp>

function setup() {
  const config = loadConfig({ MINTAGE_ADMIN_TOKEN: ADMIN, MINTAGE_PUBLIC_URL: 'https://stamp.example.com' })
  const db = openDb(':memory:')
  const blobs = new BlobStore(mkdtempSync(join(tmpdir(), 'mintage-write-')))
  // 시작하지 않은 큐: kick 은 불리지만 작업을 꺼내지 않으므로 작업 수를 그대로 셀 수 있다.
  const queue = new JobQueue({ db, blobs, concurrency: 1 })
  const kick = vi.spyOn(queue, 'kick')
  const app = createApp({ config, db, blobs, queue })
  return { app, db, kick }
}

function call(app: App, method: string, path: string, body?: BodyInit, headers: Record<string, string> = {}, token = ADMIN) {
  return app.request(path, { method, body, headers: { Authorization: `Bearer ${token}`, ...headers } })
}

const putJson = (app: App, path: string, json: unknown, token = ADMIN) =>
  call(app, 'PUT', path, JSON.stringify(json), { 'content-type': 'application/json' }, token)

async function withProject(): Promise<ReturnType<typeof setup>> {
  const env = setup()
  const res = await call(env.app, 'PUT', `/api/v1/projects/${P}`)
  expect(res.status).toBe(200)
  expect(await res.json()).toEqual({ slug: P })
  return env
}

async function issue(app: App, scope: 'read' | 'push'): Promise<string> {
  const res = await call(app, 'POST', '/api/v1/tokens', JSON.stringify({ name: scope, scope }), { 'content-type': 'application/json' })
  return ((await res.json()) as { token: string }).token
}

const jobCount = (db: Db): number => (db.prepare('SELECT COUNT(*) AS n FROM jobs').get() as { n: number }).n

describe('sniffImage', () => {
  it('reads magic bytes', () => {
    expect(sniffImage(PNG)).toBe('image/png')
    expect(sniffImage(JPEG)).toBe('image/jpeg')
    expect(sniffImage(new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 '))).toBe('image/webp')
    expect(sniffImage(SVG)).toBe('image/svg+xml')
    expect(sniffImage(new TextEncoder().encode('hello'))).toBeNull()
    expect(sniffImage(new Uint8Array())).toBeNull()
  })

  it('finds <svg after whitespace, XML declaration and comments', () => {
    const svg = '﻿  \n<?xml version="1.0"?>\n<!-- made by hand -->\n<svg xmlns="http://www.w3.org/2000/svg"/>'
    expect(sniffImage(new TextEncoder().encode(svg))).toBe('image/svg+xml')
    expect(sniffImage(new TextEncoder().encode('<html><svg></svg></html>'))).toBeNull()
    expect(sniffImage(new TextEncoder().encode('<svgfoo/>'))).toBeNull()
  })
})

describe('projects', () => {
  it('PUT creates the project idempotently and validates the slug', async () => {
    const { app } = setup()
    expect((await call(app, 'PUT', `/api/v1/projects/${P}`)).status).toBe(200)
    expect((await call(app, 'PUT', `/api/v1/projects/${P}`)).status).toBe(200)
    const bad = await call(app, 'PUT', '/api/v1/projects/Bad_Slug')
    expect(bad.status).toBe(400)
  })

  it('writes need push scope', async () => {
    const { app } = setup()
    const token = await issue(app, 'read')
    expect((await call(app, 'PUT', `/api/v1/projects/${P}`, undefined, {}, token)).status).toBe(403)
  })
})

describe('sources', () => {
  it('re-upload same bytes creates no job', async () => {
    const { app, db, kick } = await withProject()
    expect((await putJson(app, `/api/v1/projects/${P}/manifest`, exampleManifest())).status).toBe(200)
    const before = jobCount(db)

    const first = await call(app, 'PUT', `/api/v1/projects/${P}/sources/logo`, PNG)
    expect(first.status).toBe(201)
    const a = (await first.json()) as SourceInfo & { created: boolean }
    expect(a).toMatchObject({ slot: 'logo', locale: '*', version: 1, contentType: 'image/png', created: true })
    const afterFirst = jobCount(db)
    expect(afterFirst).toBeGreaterThan(before)
    const kicks = kick.mock.calls.length

    const second = await call(app, 'PUT', `/api/v1/projects/${P}/sources/logo`, PNG)
    expect(second.status).toBe(200)
    const b = (await second.json()) as SourceInfo & { created: boolean }
    expect(b).toMatchObject({ version: 1, hash: a.hash, created: false })
    expect(jobCount(db)).toBe(afterFirst)
    expect(kick.mock.calls.length).toBe(kicks)
  })

  it('rejects non-image and oversize', async () => {
    const { app } = await withProject()
    const text = await call(app, 'PUT', `/api/v1/projects/${P}/sources/logo`, 'hello, not an image')
    expect(text.status).toBe(415)
    expect(((await text.json()) as ApiError).error.code).toBe('unsupported_media')

    const big = new Uint8Array(20 * 1024 * 1024 + 1)
    big.set(PNG.subarray(0, 8))
    const tooBig = await call(app, 'PUT', `/api/v1/projects/${P}/sources/logo`, big)
    expect(tooBig.status).toBe(413)
    expect(((await tooBig.json()) as ApiError).error.code).toBe('payload_too_large')

    const list = await call(app, 'GET', `/api/v1/projects/${P}/sources`)
    expect(await list.json()).toEqual([])
  })

  it('sniff trusts bytes not headers', async () => {
    const { app } = await withProject()
    const res = await call(app, 'PUT', `/api/v1/projects/${P}/sources/photo`, JPEG, { 'content-type': 'image/png' })
    expect(res.status).toBe(201)
    expect(((await res.json()) as SourceInfo).contentType).toBe('image/jpeg')
  })

  it('localized source upload', async () => {
    const { app } = await withProject()
    const en = await call(app, 'PUT', `/api/v1/projects/${P}/sources/screen-home?locale=en`, PNG)
    expect(((await en.json()) as SourceInfo).locale).toBe('en')
    const common = await call(app, 'PUT', `/api/v1/projects/${P}/sources/screen-home`, PNG)
    expect(((await common.json()) as SourceInfo).locale).toBe('*')

    const bad = await call(app, 'PUT', `/api/v1/projects/${P}/sources/screen-home?locale=not_a_locale`, PNG)
    expect(bad.status).toBe(400)

    const list = (await (await call(app, 'GET', `/api/v1/projects/${P}/sources`)).json()) as SourceInfo[]
    expect(list.map((s) => [s.slot, s.locale, s.version])).toEqual([
      ['screen-home', '*', 1],
      ['screen-home', 'en', 1],
    ])
  })

  it('GET lists only the latest version', async () => {
    const { app } = await withProject()
    await call(app, 'PUT', `/api/v1/projects/${P}/sources/logo`, PNG)
    await call(app, 'PUT', `/api/v1/projects/${P}/sources/logo`, SVG)
    const list = (await (await call(app, 'GET', `/api/v1/projects/${P}/sources`)).json()) as SourceInfo[]
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ slot: 'logo', version: 2, contentType: 'image/svg+xml' })
  })

  it('upload survives a reconcile failure (R22)', async () => {
    const { app, db } = await withProject()
    expect((await putJson(app, `/api/v1/projects/${P}/manifest`, exampleManifest())).status).toBe(200)
    // 저장된 매니페스트를 읽을 수 없게 만든다(새 core 가 옛 매니페스트를 거부하는 경우).
    db.prepare('UPDATE manifests SET json = ? WHERE project = ?').run('{', P)
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const res = await call(app, 'PUT', `/api/v1/projects/${P}/sources/logo`, PNG)
      expect(res.status).toBe(201)
      expect(await res.json()).toMatchObject({ slot: 'logo', version: 1, created: true })
      const tmpl = await putJson(app, `/api/v1/projects/${P}/templates/hero`, builtinTemplates['builtin/banner-basic'])
      expect(tmpl.status).toBe(200)
      expect(logged).toHaveBeenCalledTimes(2)
    } finally {
      logged.mockRestore()
    }
    const list = (await (await call(app, 'GET', `/api/v1/projects/${P}/sources`)).json()) as SourceInfo[]
    expect(list.map((s) => s.slot)).toEqual(['logo'])
  })

  it('unknown project is 404', async () => {
    const { app } = setup()
    expect((await call(app, 'PUT', `/api/v1/projects/${P}/sources/logo`, PNG)).status).toBe(404)
    expect((await call(app, 'GET', `/api/v1/projects/${P}/sources`)).status).toBe(404)
    expect((await putJson(app, `/api/v1/projects/${P}/manifest`, exampleManifest())).status).toBe(404)
  })
})

describe('manifest', () => {
  it('manifest validation errors are 422 with issues', async () => {
    const { app } = await withProject()
    const m = exampleManifest()
    m.profiles.favicon.preset = 'no-such-preset'
    const res = await putJson(app, `/api/v1/projects/${P}/manifest`, m)
    expect(res.status).toBe(422)
    const body = (await res.json()) as ApiError
    expect(body.error.code).toBe('invalid_manifest')
    expect(body.error.issues?.map((i) => i.path)).toContain('profiles.favicon.preset')

    const notJson = await call(app, 'PUT', `/api/v1/projects/${P}/manifest`, '{', { 'content-type': 'application/json' })
    expect(notJson.status).toBe(422)
  })

  it('custom size out of range is 422 (R16)', async () => {
    const { app } = await withProject()
    const m = exampleManifest()
    m.profiles.hero = { preset: 'custom', size: [8193, 400], out: 'c/{locale}.png' }
    const res = await putJson(app, `/api/v1/projects/${P}/manifest`, m)
    expect(res.status).toBe(422)
    expect(((await res.json()) as ApiError).error.issues?.map((i) => i.path)).toEqual(['profiles.hero.size'])
  })

  it('project in body must match the path', async () => {
    const { app } = await withProject()
    const res = await putJson(app, `/api/v1/projects/${P}/manifest`, { ...exampleManifest(), project: 'other' })
    expect(res.status).toBe(422)
    const body = (await res.json()) as ApiError
    expect(body.error.code).toBe('invalid_manifest')
    expect(body.error.issues?.map((i) => i.path)).toEqual(['project'])
  })

  it('manifest push reports counts', async () => {
    const { app, db, kick } = await withProject()
    const res = await putJson(app, `/api/v1/projects/${P}/manifest`, exampleManifest())
    expect(res.status).toBe(200)
    const counts = (await res.json()) as ManifestPushResponse
    expect(counts.outputs).toBeGreaterThan(0)
    expect(counts.queued + counts.unchanged + counts.failed).toBe(counts.outputs)
    expect(counts.failed).toBeGreaterThan(0)
    const failed = outputs.list(db, P).filter((o) => o.status === 'failed')
    expect(failed).toHaveLength(counts.failed)
    for (const o of failed) expect(o.error).toMatch(/원본 \S+ 이 없습니다/)
    expect(kick).toHaveBeenCalled()
  })
})

describe('errors are ApiError', () => {
  it('manifest reconcile failure is 500 internal', async () => {
    const { app, db } = await withProject()
    // 매니페스트 저장은 되지만 재조정이 쓰는 표가 없어 던진다.
    db.exec('DROP TABLE outputs')
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const res = await putJson(app, `/api/v1/projects/${P}/manifest`, exampleManifest())
      expect(res.status).toBe(500)
      expect(res.headers.get('content-type')).toContain('application/json')
      const body = (await res.json()) as ApiError
      expect(body.error.code).toBe('internal')
      expect(JSON.stringify(body)).not.toContain('outputs')
      expect(logged).toHaveBeenCalled()
    } finally {
      logged.mockRestore()
    }
  })

  it('unknown path is 404 not_found', async () => {
    const { app } = setup()
    const res = await call(app, 'GET', '/api/v1/no-such-thing')
    expect(res.status).toBe(404)
    expect(((await res.json()) as ApiError).error.code).toBe('not_found')
  })
})

describe('templates', () => {
  const banner = builtinTemplates['builtin/banner-basic']

  it('invalid template is 422', async () => {
    const { app } = await withProject()
    const res = await putJson(app, `/api/v1/projects/${P}/templates/hero`, { nope: true })
    expect(res.status).toBe(422)
    const body = (await res.json()) as ApiError
    expect(body.error.code).toBe('invalid_template')
    expect(body.error.issues?.length).toBeGreaterThan(0)
  })

  it('uploaded template is referenced as project/<name>', async () => {
    const { app, db } = await withProject()
    const m = exampleManifest()
    m.profiles['readme-banner'].template = 'project/hero'
    m.templates = { hero: 'hero.json' }
    await call(app, 'PUT', `/api/v1/projects/${P}/sources/logo`, SVG)
    await putJson(app, `/api/v1/projects/${P}/manifest`, m)
    const bannerRow = () => outputs.list(db, P).find((o) => o.id.includes('readme-banner'))!
    expect(bannerRow().status).toBe('failed')
    expect(bannerRow().error).toContain('project/hero')

    const res = await putJson(app, `/api/v1/projects/${P}/templates/hero`, banner)
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ id: 'project/hero' })
    expect(bannerRow().error).toBe(null)
    expect(bannerRow().status).toBe('pending')
  })
})

describe('fonts', () => {
  it('woff2 font rejected 415', async () => {
    const { app } = setup()
    const woff2 = new Uint8Array(64)
    woff2.set(new TextEncoder().encode('wOF2'))
    const res = await call(app, 'PUT', '/api/v1/fonts/Inter', woff2)
    expect(res.status).toBe(415)
    expect(((await res.json()) as ApiError).error.code).toBe('unsupported_media')
  })

  it('font upload needs admin, stores weight/style and requeues every project', async () => {
    const { app, db, kick } = await withProject()
    await call(app, 'PUT', `/api/v1/projects/${P}/sources/logo`, SVG)
    await putJson(app, `/api/v1/projects/${P}/manifest`, exampleManifest())
    const before = jobCount(db)
    kick.mockClear()

    const woff = fixture('fonts/inter-latin-400-normal.woff')
    expect((await call(app, 'PUT', '/api/v1/fonts/Inter', woff, {}, await issue(app, 'push'))).status).toBe(403)
    expect((await call(app, 'PUT', '/api/v1/fonts/Inter?weight=950', woff)).status).toBe(400)
    expect((await call(app, 'PUT', '/api/v1/fonts/Inter?style=oblique', woff)).status).toBe(400)

    const res = await call(app, 'PUT', '/api/v1/fonts/Inter?weight=700&style=italic', woff)
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ name: 'Inter', weight: 700, style: 'italic' })
    expect(fontsRepo.list(db)).toEqual([expect.objectContaining({ name: 'Inter', weight: 700, style: 'italic' })])
    // 폰트 해시는 지문에 든다 — 그리던 산출물이 다시 작업으로 들어간다.
    expect(jobCount(db)).toBeGreaterThan(before)
    expect(kick).toHaveBeenCalled()
  })
})
