import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { bareApp } from './bare-app.ts'
import { loadConfig } from '../src/config.ts'
import { SECRET } from './env.ts'

const INDEX = '<!doctype html><html><head><title>web</title></head><body>web app</body></html>'
let webDir = ''
let app: ReturnType<typeof bareApp>
let plain: ReturnType<typeof bareApp>

function make(dir: string | undefined) {
  const config = loadConfig({
    AUTH_SECRET: SECRET,
    PUBLIC_URL: 'https://a.example.test',
    ...(dir ? { MINTAGE_WEB_DIR: dir } : {}),
  })
  return bareApp(config)
}

beforeAll(() => {
  const base = mkdtempSync(join(tmpdir(), 'mintage-web-'))
  webDir = join(base, 'dist')
  mkdirSync(join(webDir, 'assets'), { recursive: true })
  writeFileSync(join(webDir, 'index.html'), INDEX)
  writeFileSync(join(webDir, 'assets', 'app.js'), 'console.log(1)')
  writeFileSync(join(webDir, 'app.webmanifest'), '{}')
  writeFileSync(join(base, 'secret.txt'), 'TOPSECRET')
  symlinkSync(join(base, 'secret.txt'), join(webDir, 'link.txt'))
  app = make(webDir)
  plain = make(undefined)
})

describe('web static', () => {
  it('serves asset with immutable cache', async () => {
    const res = await app.request('/assets/app.js')
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toMatch(/javascript/)
    expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    expect(await res.text()).toBe('console.log(1)')
  })

  it('serves the web app manifest with its own type', async () => {
    expect((await app.request('/app.webmanifest')).headers.get('content-type')).toMatch(/^application\/manifest\+json/)
  })

  it('missing asset is 404, not index', async () => {
    expect((await app.request('/assets/nope.js')).status).toBe(404)
  })

  it('deep path falls back to index.html', async () => {
    const res = await app.request('/projects/demo/config')
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toMatch(/^text\/html/)
    expect(res.headers.get('cache-control')).toBe('no-cache')
    expect(await res.text()).toContain('web app')
  })

  it('spa fallback does not swallow api 404', async () => {
    const res = await app.request('/api/v1/nope')
    expect(res.status).toBe(404)
    expect(res.headers.get('content-type')).toMatch(/json/)
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('not_found')
  })

  it('llms.txt still text', async () => {
    const res = await app.request('/llms.txt')
    expect(res.headers.get('content-type')).toBe('text/plain; charset=utf-8')
    expect((await res.text()).startsWith('# mintage-stamp')).toBe(true)
  })

  it('root html is the web app with llms link', async () => {
    const res = await app.request('/', { headers: { accept: 'text/html' } })
    expect(res.status).toBe(200)
    expect(res.headers.get('link')).toBe('</llms.txt>; rel="alternate"; type="text/markdown"')
    expect(res.headers.get('vary')).toMatch(/accept/i)
    const body = await res.text()
    expect(body).toContain('web app')
    expect(body).toContain('<link rel="alternate" type="text/markdown" href="/llms.txt">')
  })

  it('vite-built index keeps a single llms link', async () => {
    // Vite 는 index.html 의 `<link … />` 를 그대로 둔다. 모양이 달라도 이미 있으면 더 넣지 않는다.
    const dir = mkdtempSync(join(tmpdir(), 'mintage-web-'))
    writeFileSync(
      join(dir, 'index.html'),
      '<html><head><link rel="alternate" type="text/markdown" href="/llms.txt" />\n</head><body></body></html>',
    )
    const body = await (await make(dir).request('/', { headers: { accept: 'text/html' } })).text()
    expect(body.match(/href="\/llms\.txt"/g)).toHaveLength(1)
  })

  it('an existing llms link counts whatever its attribute order', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mintage-web-'))
    writeFileSync(
      join(dir, 'index.html'),
      '<html><head><link href="/llms.txt" type="text/markdown" rel="alternate">\n</head><body></body></html>',
    )
    const body = await (await make(dir).request('/', { headers: { accept: 'text/html' } })).text()
    expect(body.match(/href="\/llms\.txt"/g)).toHaveLength(1)
  })

  it('root text accept still gets guide', async () => {
    const res = await app.request('/', { headers: { accept: 'text/markdown' } })
    expect((await res.text()).startsWith('# mintage-stamp')).toBe(true)
  })

  it('path traversal is 404', async () => {
    for (const p of ['/assets/..%2f..%2fsecret.txt', '/%00', '/..%5csecret.txt']) {
      const res = await app.request(p)
      expect(res.status, p).toBe(404)
      expect(await res.text()).not.toContain('TOPSECRET')
    }
  })

  it('dot segments never leak files outside the web dir', async () => {
    // URL 파서가 %2e%2e 를 먼저 접으므로 /secret.txt 가 되어 index 로 떨어질 수 있다. 어느 쪽이든 바깥 파일은 새지 않는다.
    for (const p of ['/link.txt', '/%2e%2e/secret.txt', '/assets/%2e%2e/%2e%2e/secret.txt', '/../secret.txt']) {
      const res = await app.request(p)
      expect(await res.text(), p).not.toContain('TOPSECRET')
    }
  })

  it('non-get methods are not served', async () => {
    expect((await app.request('/assets/app.js', { method: 'POST' })).status).toBe(404)
  })

  it('security headers on web responses', async () => {
    for (const p of ['/', '/assets/app.js', '/deep/path']) {
      const res = await app.request(p, { headers: { accept: 'text/html' } })
      expect(res.headers.get('x-frame-options'), p).toBe('DENY')
      expect(res.headers.get('referrer-policy'), p).toBe('same-origin')
      const csp = res.headers.get('content-security-policy') ?? ''
      expect(csp, p).toContain("script-src 'self'")
      expect(csp, p).toContain("img-src 'self' blob: data:")
    }
  })

  it('nosniff on web responses including 404', async () => {
    for (const p of ['/', '/assets/app.js', '/deep/path', '/assets/nope.js', '/..%2fsecret.txt', '/api/v1/nope']) {
      const res = await app.request(p, { headers: { accept: 'text/html' } })
      expect(res.headers.get('x-content-type-options'), `${p} ${res.status}`).toBe('nosniff')
    }
    expect((await plain.request('/', { headers: { accept: 'text/html' } })).headers.get('x-content-type-options')).toBe('nosniff')
  })

  it('no web dir keeps old root page', async () => {
    const res = await plain.request('/', { headers: { accept: 'text/html' } })
    expect(await res.text()).toContain('에이전트는 이 서비스의 사용법을 <a href="/llms.txt">/llms.txt</a> 에서 읽을 수 있습니다')
    expect(res.headers.get('content-security-policy')).toBeNull()
    expect((await plain.request('/projects/x')).status).toBe(404)
  })
})
