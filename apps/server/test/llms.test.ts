import { describe, expect, it } from 'vitest'
import { createApp } from '../src/app.ts'
import { loadConfig } from '../src/config.ts'
import { openDb } from '../src/db.ts'
import { llmsText } from '../src/llms.ts'

const URL_A = 'https://a.example.test'
const URL_B = 'https://b.example.test'

function appFor(publicUrl: string) {
  const config = loadConfig({ MINTAGE_ADMIN_TOKEN: 'a'.repeat(32), MINTAGE_PUBLIC_URL: publicUrl })
  return createApp({ config, db: openDb(':memory:') })
}

describe('llms.txt', () => {
  it('llms first lines', () => {
    const lines = llmsText(URL_A).split('\n')
    expect(lines[0]).toBe('# mintage-stamp')
    expect(lines[1]?.startsWith('> ')).toBe(true)
  })

  it('llms uses public url', () => {
    const a = llmsText(URL_A)
    const b = llmsText(URL_B)
    expect(a).toContain(URL_A)
    expect(a).not.toContain(URL_B)
    expect(b).toContain(URL_B)
    expect(b).not.toContain(URL_A)
  })

  it('serves text/plain', async () => {
    const res = await appFor(URL_A).request('/llms.txt')
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('text/plain; charset=utf-8')
    expect((await res.text()).startsWith('# mintage-stamp')).toBe(true)
  })

  it('root content negotiation', async () => {
    const app = appFor(URL_A)
    const check = async (accept: string | undefined, kind: 'llms' | 'html') => {
      const res = await app.request('/', accept === undefined ? {} : { headers: { accept } })
      expect(res.status).toBe(200)
      expect(res.headers.get('vary')).toMatch(/accept/i)
      expect(res.headers.get('link')).toBe('</llms.txt>; rel="alternate"; type="text/markdown"')
      const body = await res.text()
      if (kind === 'llms') {
        expect(body.split('\n')[0]).toBe('# mintage-stamp')
      } else {
        expect(res.headers.get('content-type')).toMatch(/^text\/html/)
        expect(body).toContain('에이전트는 이 서비스의 사용법을 <a href="/llms.txt">/llms.txt</a> 에서 읽는다')
        expect(body).toContain('<link rel="alternate" type="text/markdown" href="/llms.txt">')
      }
    }
    await check('text/markdown, text/html, */*', 'llms')
    await check('text/plain, text/html', 'llms')
    await check('text/html,*/*;q=0.8', 'html')
    await check('text/html, text/markdown', 'html')
    await check('*/*', 'html')
    await check(undefined, 'html')
  })

  it('llms lists exactly the registered api routes', async () => {
    const app = appFor(URL_A)
    const registered = new Set(
      app.routes.filter((r) => r.method !== 'ALL' && r.path.startsWith('/api/v1')).map((r) => `${r.method} ${r.path}`),
    )
    const documented = new Set(
      [...llmsText(URL_A).matchAll(/^- `(GET|PUT|POST|DELETE|PATCH) (\/api\/v1\S*?)`/gm)].map((m) => `${m[1]} ${m[2]}`),
    )
    expect(registered.size).toBeGreaterThan(10)
    expect(documented).toEqual(registered)
  })
})
