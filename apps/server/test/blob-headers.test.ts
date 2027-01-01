import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { OutputInfo } from '@mintage/core'
import { describe, expect, it } from 'vitest'
import { createApp } from '../src/app.ts'
import { BlobStorage } from '../src/blobs.ts'
import { loadConfig } from '../src/config.ts'
import { JobQueue } from '../src/worker.ts'
import { serverDb } from './pg.ts'
import { SECRET } from './env.ts'

const FIXTURES = new URL('../../../packages/core/test/fixtures/', import.meta.url)
const PNG = new Uint8Array(readFileSync(new URL('images/logo.png', FIXTURES)))
const ADMIN = 'a'.repeat(32)
const P = 'proj-a'
const ORIGIN = 'https://stamp.example.com'
const BLOB_CSP = "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox"
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')

// 리뷰어가 재현한 공격 본문: 같은 출처 문서로 열리면 쿠키와 Origin 을 갖춰 전역 토큰을 만든다.
const EVIL_SVG = new TextEncoder().encode(
  `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><script>fetch('/api/v1/tokens',{method:'POST',headers:{'content-type':'application/json','X-Mintage-Client':'web'},body:'{"name":"x","scope":"push"}'})</script><rect width="16" height="16"/></svg>`,
)

async function setup() {
  const config = loadConfig({ AUTH_SECRET: SECRET, PUBLIC_URL: ORIGIN })
  const db = await serverDb({ admin: ADMIN })
  const blobs = new BlobStorage(mkdtempSync(join(tmpdir(), 'mintage-blobhdr-')))
  const queue = new JobQueue({
    db,
    blobs,
    concurrency: 1,
    generate: async () => [
      { name: 'favicon.svg', bytes: EVIL_SVG, contentType: 'image/svg+xml' },
      { name: 'favicon.html', bytes: new TextEncoder().encode('<script>alert(1)</script>'), contentType: 'text/html' },
      { name: 'favicon-32.png', bytes: PNG, contentType: 'image/png' },
    ],
  })
  const app = createApp({ config, db, blobs, queue })
  const req = (token: string, method: string, path: string, body?: BodyInit, headers: Record<string, string> = {}) =>
    app.request(path, { method, body, headers: { Authorization: `Bearer ${token}`, ...headers } })
  return { app, queue, req }
}

type Env = Awaited<ReturnType<typeof setup>>

async function issue(env: Env, scope: 'read' | 'push', project?: string): Promise<string> {
  const res = await env.req(ADMIN, 'POST', '/api/v1/tokens', JSON.stringify({ name: `t-${scope}`, scope, project }), {
    'content-type': 'application/json',
  })
  expect(res.status).toBe(201)
  return ((await res.json()) as { token: string }).token
}

function expectSandboxed(res: Response) {
  expect(res.headers.get('content-security-policy')).toBe(BLOB_CSP)
  expect(res.headers.get('x-content-type-options')).toBe('nosniff')
}

async function seeded() {
  const env = await setup()
  expect((await env.req(ADMIN, 'PUT', `/api/v1/projects/${P}`)).status).toBe(200)
  const push = await issue(env, 'push', P)
  // 프로젝트 전용 push 토큰으로 스크립트가 든 SVG 를 원본으로 올린다(업로드는 SVG 를 받는다).
  expect((await env.req(push, 'PUT', `/api/v1/projects/${P}/sources/logo`, EVIL_SVG)).status).toBe(201)
  expect((await env.req(ADMIN, 'PUT', `/api/v1/projects/${P}/sources/icon`, PNG)).status).toBe(201)
  return { env, push }
}

describe('blob response headers', () => {
  it('project blob SVG is sandboxed and downloaded', async () => {
    const { env, push } = await seeded()
    const res = await env.req(push, 'GET', `/api/v1/projects/${P}/blobs/${sha(EVIL_SVG)}`)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/svg+xml')
    expectSandboxed(res)
    expect(res.headers.get('content-disposition')).toBe('attachment')
  })

  it('project blob PNG renders inline with the same CSP', async () => {
    const { env } = await seeded()
    const res = await env.req(ADMIN, 'GET', `/api/v1/projects/${P}/blobs/${sha(PNG)}`)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/png')
    expectSandboxed(res)
    expect(res.headers.get('content-disposition')).toBeNull()
  })

  it('global blob route has the same headers', async () => {
    const { env } = await seeded()
    const res = await env.req(ADMIN, 'GET', `/api/v1/blobs/${sha(EVIL_SVG)}`)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('application/octet-stream')
    expectSandboxed(res)
  })

  it('output svg and html files are sandboxed and downloaded, png inline', async () => {
    const { env } = await seeded()
    const cfg = { locales: ['en'], defaultLocale: 'en', profiles: { favicon: { preset: 'favicon', sources: { icon: 'logo' } } } }
    const saved = await env.req(ADMIN, 'PUT', `/api/v1/projects/${P}/config`, JSON.stringify(cfg), {
      'content-type': 'application/json',
      'If-Match': '"v1"',
    })
    expect(saved.status, await saved.clone().text()).toBe(200)
    await env.queue.start()
    await env.queue.drain()
    await env.queue.stop()
    const outs = (await (await env.req(ADMIN, 'GET', `/api/v1/projects/${P}/outputs`)).json()) as OutputInfo[]
    const out = outs.find((o) => o.id.startsWith('favicon/'))!
    expect(out.files.map((f) => f.name).sort()).toEqual(['favicon-32.png', 'favicon.html', 'favicon.svg'])
    const file = (name: string) =>
      env.req(ADMIN, 'GET', `/api/v1/projects/${P}/outputs/${encodeURIComponent(out.id)}/files?name=${encodeURIComponent(name)}`)

    for (const [name, type] of [
      ['favicon.svg', 'image/svg+xml'],
      ['favicon.html', 'text/html'],
    ] as const) {
      const res = await file(name)
      expect(res.status, name).toBe(200)
      expect(res.headers.get('content-type')).toBe(type)
      expectSandboxed(res)
      expect(res.headers.get('content-disposition')).toBe(`attachment; filename="${name}"`)
    }
    const png = await file('favicon-32.png')
    expect(png.status).toBe(200)
    expectSandboxed(png)
    expect(png.headers.get('content-disposition')).toBeNull()

    // 산출물 파일은 프로젝트 blob 경로로도 나가고 같은 헤더를 받는다.
    const html = out.files.find((f) => f.name === 'favicon.html')!
    const viaBlob = await env.req(ADMIN, 'GET', `/api/v1/projects/${P}/blobs/${html.hash}`)
    expect(viaBlob.headers.get('content-type')).toBe('text/html')
    expectSandboxed(viaBlob)
    expect(viaBlob.headers.get('content-disposition')).toBe('attachment')
  })

  // 리뷰 C1 재현: 프로젝트 push 토큰이 올린 SVG 가 앱 출처에서 문서로 실행되면 관리 권한으로 올라간다.
  // 서버가 막을 수 있는 끝은 응답 헤더다 — sandbox CSP 면 브라우저가 그 문서의 스크립트를 돌리지 않고,
  // 출처도 불투명해져 쿠키를 실은 같은 출처 fetch 를 할 수 없다.
  it('regression: script-bearing SVG from a project token cannot run as same-origin document', async () => {
    const { env, push } = await seeded()
    const res = await env.req(push, 'GET', `/api/v1/projects/${P}/blobs/${sha(EVIL_SVG)}`)
    expect(res.status).toBe(200)
    // 본문은 그대로다(서버는 내용을 고치지 않는다). 막는 것은 헤더다.
    expect(new TextDecoder().decode(await res.arrayBuffer())).toContain('<script>')
    const csp = res.headers.get('content-security-policy') ?? ''
    const directives = csp.split(';').map((d) => d.trim())
    expect(directives).toContain('sandbox')
    expect(directives).toContain("default-src 'none'")
    expect(directives.some((d) => d.startsWith('script-src'))).toBe(false)
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('content-disposition')).toBe('attachment')
  })
})

describe('nosniff on every response', () => {
  it('API json, errors and global notFound', async () => {
    const { env } = await seeded()
    for (const [token, path] of [
      [ADMIN, '/api/v1/projects'],
      [ADMIN, `/api/v1/projects/${P}/sources`],
      ['', '/api/v1/projects'],
      [ADMIN, '/api/v1/nope'],
      [ADMIN, '/api/v1/health'],
      [ADMIN, '/llms.txt'],
    ] as const) {
      const res = await env.app.request(path, token ? { headers: { Authorization: `Bearer ${token}` } } : {})
      expect(res.headers.get('x-content-type-options'), `${path} ${res.status}`).toBe('nosniff')
    }
  })
})
