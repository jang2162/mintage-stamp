import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ApiError, AssetInfo } from '@mintage/core'
import sharp from 'sharp'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../src/app.ts'
import { BlobStorage } from '../src/blobs.ts'
import { loadConfig } from '../src/config.ts'
import { RenderBusyError, RenderLimiter, RenderTimeoutError } from '../src/render-limit.ts'
import { JobQueue } from '../src/worker.ts'
import { serverDb } from './pg.ts'
import { SECRET } from './env.ts'

const FIXTURES = new URL('../../../packages/core/test/fixtures/', import.meta.url)
const fixture = (path: string): Uint8Array<ArrayBuffer> => new Uint8Array(readFileSync(new URL(path, FIXTURES)))
const LOGO_SVG = fixture('images/logo.svg')
const LOGO_PNG = fixture('images/logo.png')

const ADMIN = 'a'.repeat(32)
const P = 'tote-notes'
const OTHER = 'aaa-other'
const RENDER = `/api/v1/projects/${P}/render`
const BANNER_ID = 'banner/-/-/en'

/** banner-basic 에 프로젝트 자산 그림을 하나 더한 템플릿. 자산까지 작업 큐와 미리보기가 같은 길로 읽는지 본다. */
function heroTemplate(asset: string) {
  return {
    size: [1200, 300],
    layers: [
      { type: 'rect', fill: '{{brand.background}}' },
      { type: 'image', slot: 'logo', x: 60, y: 60, w: 180, h: 180, fit: 'contain' },
      { type: 'image', asset, x: 1080, y: 20, w: 100, h: 100, fit: 'contain', opacity: 0.5 },
      {
        type: 'text',
        var: 'title',
        x: 280,
        y: 100,
        w: 760,
        font: 'Pretendard',
        size: 72,
        weight: 700,
        color: '{{brand.foreground}}',
        maxLines: 2,
      },
    ],
  }
}

const CONFIG = {
  locales: ['ko', 'en'],
  defaultLocale: 'ko',
  profiles: {
    banner: {
      preset: 'github/readme-banner',
      template: 'project/hero',
      locales: ['en'],
      vars: { title: 'Tote Notes', 'brand.background': '#0f172a', 'brand.foreground': '#ffffff' },
    },
  },
}

const queues: JobQueue[] = []
afterEach(async () => {
  await Promise.all(queues.splice(0).map((q) => q.stop()))
})

async function setup(renderLimiter?: RenderLimiter) {
  const config = loadConfig({ AUTH_SECRET: SECRET, PUBLIC_URL: 'https://stamp.example.com' })
  const db = await serverDb({ admin: ADMIN })
  const blobs = new BlobStorage(mkdtempSync(join(tmpdir(), 'mintage-render-')))
  const queue = new JobQueue({ db, blobs, concurrency: 1 })
  queues.push(queue)
  const app = createApp({ config, db, blobs, queue, ...(renderLimiter ? { renderLimiter } : {}) })
  const send = (method: string, path: string, opts: { token?: string; body?: BodyInit; headers?: Record<string, string> } = {}) =>
    app.request(path, { method, body: opts.body, headers: { Authorization: `Bearer ${opts.token ?? ADMIN}`, ...opts.headers } })
  const json = (method: string, path: string, body: unknown, headers: Record<string, string> = {}, token?: string) =>
    send(method, path, {
      body: JSON.stringify(body),
      headers: { 'content-type': 'application/json', ...headers },
      ...(token ? { token } : {}),
    })
  const issue = async (scope: 'read' | 'push', project?: string): Promise<string> => {
    const res = await json('POST', '/api/v1/tokens', { name: `${scope}-${project ?? 'all'}`, scope, project })
    expect(res.status).toBe(201)
    return ((await res.json()) as { token: string }).token
  }
  return { app, db, blobs, queue, send, json, issue }
}

type Env = Awaited<ReturnType<typeof setup>>

/** 자산 → 템플릿 → 원본 → 설정 순으로 올린다(설정이 가리키기 전에 템플릿이 있어야 한다). */
async function withProject(renderLimiter?: RenderLimiter): Promise<Env & { template: ReturnType<typeof heroTemplate> }> {
  const env = await setup(renderLimiter)
  expect((await env.send('PUT', `/api/v1/projects/${P}`)).status).toBe(200)
  expect((await env.send('PUT', `/api/v1/projects/${OTHER}`)).status).toBe(200)
  const asset = (await (await env.send('PUT', `/api/v1/projects/${P}/assets`, { body: LOGO_PNG })).json()) as AssetInfo
  const template = heroTemplate(asset.hash)
  const saved = await env.json('PUT', `/api/v1/projects/${P}/templates/hero`, template, { 'If-None-Match': '*' })
  expect(saved.status, await saved.clone().text()).toBe(201)
  expect((await env.send('PUT', `/api/v1/projects/${P}/sources/logo`, { body: LOGO_SVG })).status).toBe(201)
  const cfg = await env.json('PUT', `/api/v1/projects/${P}/config`, CONFIG, { 'If-Match': '"v1"' })
  expect(cfg.status, await cfg.clone().text()).toBe(200)
  return { ...env, template }
}

const render = (env: Env, body: unknown, token?: string) => env.json('POST', RENDER, body, {}, token)
const bytesOf = async (res: Response) => new Uint8Array(await res.arrayBuffer())
const errorOf = async (res: Response) => ((await res.json()) as ApiError).error

async function pixel(png: Uint8Array, x: number, y: number): Promise<number[]> {
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true })
  const i = (y * info.width + x) * info.channels
  return [...data.subarray(i, i + 3)]
}

/** 미뤄 둔 지연. 테스트가 ms 별로 골라 끝낸다 — 실제로 몇 초씩 기다리지 않는다. */
function manualDelay() {
  const pending: { ms: number; resolve: () => void }[] = []
  const delay = (ms: number) => new Promise<void>((resolve) => pending.push({ ms, resolve }))
  const fire = (ms: number) => {
    for (const p of pending.splice(0).filter((p) => (p.ms === ms ? (p.resolve(), false) : true))) pending.push(p)
  }
  return { delay, pending, fire }
}

describe('preview render', () => {
  it('preview equals generated output bytes', async () => {
    const env = await withProject()
    await env.queue.start()
    await env.queue.drain()
    const file = await env.send('GET', `/api/v1/projects/${P}/outputs/${encodeURIComponent(BANNER_ID)}/files?name=readme-banner.png`)
    expect(file.status, await file.clone().text()).toBe(200)
    const generated = await bytesOf(file)

    const res = await render(env, { template: env.template, profile: 'banner', locale: 'en' })
    expect(res.status, await res.clone().text()).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/png')
    expect(res.headers.get('x-mintage-missing')).toBeNull()
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(res.headers.get('content-security-policy')).toContain('sandbox')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    const preview = await bytesOf(res)
    expect(preview.length).toBeGreaterThan(0)
    expect(Buffer.from(preview).equals(Buffer.from(generated))).toBe(true)
  }, 60_000)

  it('preview uses unsaved template and vars', async () => {
    const env = await withProject()
    // 저장된 템플릿과 다른 초안: 전체를 빨강으로 칠한 사각형 하나.
    const red = await render(env, { template: { size: [1200, 300], layers: [{ type: 'rect', fill: '#ff0000' }] }, profile: 'banner' })
    expect(red.status, await red.clone().text()).toBe(200)
    const png = await bytesOf(red)
    expect(await sharp(png).metadata()).toMatchObject({ width: 1280, height: 320 })
    expect(await pixel(png, 640, 160)).toEqual([255, 0, 0])

    // 저장 안 한 문구는 저장된 값을 덮는다.
    const saved = await bytesOf(await render(env, { template: env.template, profile: 'banner' }))
    const edited = await bytesOf(await render(env, { template: env.template, profile: 'banner', vars: { title: 'Edited title' } }))
    const again = await bytesOf(await render(env, { template: env.template, profile: 'banner', vars: { title: 'Tote Notes' } }))
    expect(Buffer.from(edited).equals(Buffer.from(saved))).toBe(false)
    expect(Buffer.from(again).equals(Buffer.from(saved))).toBe(true)
  }, 60_000)

  it('missing source drawn as placeholder with header', async () => {
    const env = await withProject()
    const draft = {
      size: [1200, 300],
      layers: [
        { type: 'rect', fill: '#ffffff' },
        { type: 'image', slot: 'hero-shot', x: 0, y: 0, w: 600, h: 300 },
        { type: 'text', var: 'subtitle', x: 700, y: 100, w: 400, font: 'Pretendard', size: 40, color: '#000000' },
      ],
    }
    const res = await render(env, { template: draft, profile: 'banner' })
    expect(res.status, await res.clone().text()).toBe(200)
    expect(res.headers.get('x-mintage-missing')).toBe('slot:hero-shot,var:subtitle')
    const png = await bytesOf(res)
    // 빠진 원본 자리는 회색 자리표시다(#475569).
    expect(await pixel(png, 100, 100)).toEqual([0x47, 0x55, 0x69])
  }, 30_000)

  it('missing names with non-ascii or newline are percent-encoded in header', async () => {
    const env = await withProject()
    const text = (v: string) => ({ type: 'text', var: v, x: 0, y: 0, w: 400, font: 'Pretendard', size: 40, color: '#000000' })
    for (const name of ['제목', 'a\nb,c']) {
      const draft = { size: [1200, 300], layers: [{ type: 'rect', fill: '#ffffff' }, text(name)] }
      const res = await render(env, { template: draft, profile: 'banner' })
      expect(res.status, await res.clone().text()).toBe(200)
      const header = res.headers.get('x-mintage-missing')!
      expect(header).toBe(`var:${encodeURIComponent(name)}`)
      const [kind, encoded] = header.split(':')
      expect([kind, decodeURIComponent(encoded!)]).toEqual(['var', name])
    }
  }, 30_000)

  it('missing glyph is 422', async () => {
    const env = await withProject()
    const res = await render(env, { template: env.template, profile: 'banner', vars: { title: '\u{13000}' } })
    expect(res.status).toBe(422)
    const error = await errorOf(res)
    expect(error.code).toBe('missing_glyph')
    expect(error.message).toContain('\u{13000}')
    expect(error.message).toContain('Pretendard')
  }, 30_000)

  it('color var that is not a color is reported and never fetched', async () => {
    const fetchSpy = vi.fn(async () => new Response(new Uint8Array()))
    vi.stubGlobal('fetch', fetchSpy)
    try {
      const env = await withProject()
      const draft = { size: [100, 100], layers: [{ type: 'rect', fill: '{{bg}}' }] }
      const res = await render(env, { template: draft, profile: 'banner', vars: { bg: 'url(http://example.com/x)' } })
      expect(res.status, await res.clone().text()).toBe(200)
      expect(res.headers.get('x-mintage-missing')).toBe('var:bg')
      // 리터럴은 스키마가 거절한다.
      const literal = await render(env, { template: { size: [100, 100], layers: [{ type: 'rect', fill: 'var(--x)' }] }, profile: 'banner' })
      expect(literal.status).toBe(422)
      expect((await errorOf(literal)).issues?.[0]?.path).toBe('template.layers.0.fill')
      expect(fetchSpy).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  }, 30_000)

  it('invalid template is 422 with issues', async () => {
    const env = await withProject()
    const res = await render(env, {
      template: { size: [10, 10], layers: [{ type: 'rect', fill: '#000000', opacity: 2 }] },
      profile: 'banner',
    })
    expect(res.status).toBe(422)
    const error = await errorOf(res)
    expect(error.code).toBe('invalid_template')
    expect(error.issues?.[0]?.path).toBe('template.layers.0.opacity')

    // 이 프로젝트에 없는 자산을 가리키는 초안도 저장과 같은 이유로 422.
    const unknown = await render(env, {
      template: { size: [10, 10], layers: [{ type: 'image', asset: 'f'.repeat(64), x: 0, y: 0, w: 1, h: 1 }] },
      profile: 'banner',
    })
    expect(unknown.status).toBe(422)
    expect((await errorOf(unknown)).issues?.[0]?.path).toBe('template.layers.0.asset')

    // 고를 수 없는 조합은 422 invalid_combo.
    const combo = await render(env, { template: env.template, profile: 'nope' })
    expect(combo.status).toBe(422)
    expect((await errorOf(combo)).code).toBe('invalid_combo')
    const locale = await render(env, { template: env.template, profile: 'banner', locale: 'ko' })
    expect(locale.status).toBe(422)
    expect((await errorOf(locale)).code).toBe('invalid_combo')

    // 본문 모양이 틀리면 400.
    expect((await render(env, { template: env.template })).status).toBe(400)
  })

  it('unsaved source mapping overrides the saved one for that render only', async () => {
    const env = await withProject()
    // 편집기가 장의 캡처를 새 원본 이름으로 올렸지만 매핑은 아직 저장하지 않았다.
    expect((await env.send('PUT', `/api/v1/projects/${P}/sources/logo-alt`, { body: LOGO_PNG })).status).toBe(201)
    const saved = await bytesOf(await render(env, { template: env.template, profile: 'banner' }))

    const mapped = await render(env, { template: env.template, profile: 'banner', sources: { logo: 'logo-alt' } })
    expect(mapped.status, await mapped.clone().text()).toBe(200)
    expect(mapped.headers.get('x-mintage-missing')).toBeNull()
    expect(Buffer.from(await bytesOf(mapped)).equals(Buffer.from(saved))).toBe(false)

    // 매핑이 가리키는 원본이 없으면 그 자리는 빠진 것이다 — 저장된 logo 로 내려가지 않는다.
    const absent = await render(env, { template: env.template, profile: 'banner', sources: { logo: 'logo-none' } })
    expect(absent.status).toBe(200)
    expect(absent.headers.get('x-mintage-missing')).toBe('slot:logo')

    // 덮어쓰기는 그 요청에만 쓴다. 저장된 설정·다음 미리보기는 그대로다.
    const after = await bytesOf(await render(env, { template: env.template, profile: 'banner' }))
    expect(Buffer.from(after).equals(Buffer.from(saved))).toBe(true)
  }, 60_000)

  it('invalid source mapping names are 422', async () => {
    const env = await withProject()
    for (const sources of [{ logo: '../other/logo' }, { logo: '' }, { '../x': 'logo' }]) {
      const res = await render(env, { template: env.template, profile: 'banner', sources })
      expect(res.status, JSON.stringify(sources)).toBe(422)
      expect((await errorOf(res)).code).toBe('invalid_sources')
    }
  })

  it('body over 1 MiB is 413', async () => {
    const env = await withProject()
    const res = await render(env, { template: env.template, profile: 'banner', vars: { title: 'x'.repeat(1024 * 1024) } })
    expect(res.status).toBe(413)
    expect((await errorOf(res)).code).toBe('payload_too_large')
  })

  it('read token cannot render', async () => {
    const env = await withProject()
    const res = await render(env, { template: env.template, profile: 'banner' }, await env.issue('read', P))
    expect(res.status).toBe(403)
    expect((await errorOf(res)).code).toBe('forbidden')
  })

  it('project token for other project is 403', async () => {
    const env = await withProject()
    const res = await render(env, { template: env.template, profile: 'banner' }, await env.issue('push', OTHER))
    expect(res.status).toBe(403)
    expect((await errorOf(res)).code).toBe('forbidden_project')
  })
})

describe('render limits', () => {
  it('third concurrent render waits then 503 after 5s', async () => {
    const clock = manualDelay()
    const limiter = new RenderLimiter({ delay: clock.delay })
    const env = await withProject(limiter)
    // 두 칸을 끝나지 않는 렌더로 채운다.
    const held: (() => void)[] = []
    for (let i = 0; i < 2; i++) void limiter.run(() => new Promise<void>((r) => held.push(r)))

    let settled = false
    const pending = Promise.resolve(render(env, { template: env.template, profile: 'banner' })).finally(() => (settled = true))
    await vi.waitFor(() => expect(clock.pending.some((p) => p.ms === 5_000)).toBe(true))
    expect(settled).toBe(false)
    clock.fire(5_000)
    const res = await pending
    expect(res.status).toBe(503)
    expect((await errorOf(res)).code).toBe('busy')
    held.forEach((r) => r())
  })

  it('render over 10s is 504', async () => {
    const clock = manualDelay()
    const limiter = new RenderLimiter({ delay: clock.delay })
    const env = await withProject(limiter)
    const pending = render(env, { template: env.template, profile: 'banner' })
    await vi.waitFor(() => expect(clock.pending.some((p) => p.ms === 10_000)).toBe(true))
    clock.fire(10_000)
    const res = await pending
    expect(res.status).toBe(504)
    expect((await errorOf(res)).code).toBe('render_timeout')
  })

  it('waiter takes the freed slot and the slot stays held until a timed-out render ends', async () => {
    const clock = manualDelay()
    const limiter = new RenderLimiter({ concurrency: 1, delay: clock.delay })
    let finishFirst!: () => void
    const first = limiter.run(() => new Promise<string>((r) => (finishFirst = () => r('first'))))
    const second = limiter.run(async () => 'second')
    // 첫 렌더가 시간을 넘겨 504 로 끝나도 실제 작업이 끝날 때까지 칸은 비지 않는다.
    clock.fire(10_000)
    await expect(first).rejects.toBeInstanceOf(RenderTimeoutError)
    expect(clock.pending.filter((p) => p.ms === 5_000)).toHaveLength(1)
    finishFirst()
    await expect(second).resolves.toBe('second')
    // 칸을 얻은 대기자는 대기 시간이 지나도 503 이 아니다.
    clock.fire(5_000)
    await expect(limiter.run(async () => 'third')).resolves.toBe('third')
  })

  it('busy error when wait expires', async () => {
    const clock = manualDelay()
    const limiter = new RenderLimiter({ concurrency: 1, delay: clock.delay })
    void limiter.run(() => new Promise(() => {}))
    const waiting = limiter.run(async () => 'never')
    clock.fire(5_000)
    await expect(waiting).rejects.toBeInstanceOf(RenderBusyError)
  })
})
