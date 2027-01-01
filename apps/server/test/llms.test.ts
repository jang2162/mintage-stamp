import { PROJECT_PATTERN, SLOT_PATTERN } from '@mintage/core'
import { describe, expect, it } from 'vitest'
import { bareApp } from './bare-app.ts'
import { oldRoutes } from './seeded.ts'
import { loadConfig } from '../src/config.ts'
import { llmsText } from '../src/llms.ts'
import { SECRETS } from './env.ts'

const URL_A = 'https://a.example.test'
const URL_B = 'https://b.example.test'

function appFor(publicUrl: string) {
  const config = loadConfig({ ...SECRETS, PUBLIC_URL: publicUrl })
  return bareApp(config)
}

describe('llms.txt', () => {
  it('llms first lines', async () => {
    const lines = llmsText(URL_A).split('\n')
    expect(lines[0]).toBe('# mintage-stamp')
    expect(lines[1]?.startsWith('> ')).toBe(true)
  })

  it('llms uses public url', async () => {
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
        expect(body).toContain('에이전트는 이 서비스의 사용법을 <a href="/llms.txt">/llms.txt</a> 에서 읽을 수 있습니다')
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

  it('llms states the contract details an agent needs', async () => {
    const t = llmsText(URL_A)
    // 이름 규칙은 core 상수에서 온다.
    expect(t).toContain(`\`${PROJECT_PATTERN.source}\``)
    expect(t).toContain(`\`${SLOT_PATTERN.source}\``)
    // :id 에는 / 가 들어 있어 인코딩해야 한다.
    expect(t).toContain('encodeURIComponent')
    // 본문이 바이트인 것은 원본·글꼴뿐이다.
    expect(t).not.toContain('쓰기는 요청 본문이 곧 파일 바이트다')
    expect(t).toContain('filesFingerprint')
    expect(t).toContain('issues')
    expect(t).toContain('created')
    expect(t).toContain('{ version, outputs, queued, unchanged, failed, removed }')
    // 설정 저장은 판 확인이 필수다.
    expect(t).toContain('If-Match: "v<버전>"')
    for (const code of ['428 `precondition_required`', '412 `version_conflict`', '422 `invalid_config`']) expect(t).toContain(code)
    // 사용자 프리셋의 판 확인과 거부 코드.
    expect(t).toContain('If-None-Match: *')
    for (const code of ['405 `method_not_allowed`', '409 `preset_in_use`', '`invalid_preset`', '422 `preset_breaks_config`']) {
      expect(t).toContain(code)
    }
    expect(t).toContain('?name=<파일 이름>')
    expect(t).not.toContain('manifest')
    expect(t).toMatch(/종료 중/)
  })

  it('llms installs the cli from npm by its own name', async () => {
    const t = llmsText(URL_A)
    expect(t).toContain('`pnpm add -D mintage-stamp`')
    expect(t).not.toContain('아직 npm 에 없다')
    // npm 의 mintage 는 남의 패키지다. 이름만 보고 받아 토큰을 넣지 않게 알린다.
    expect(t).toContain('npm 의 `mintage` 는 다른 프로젝트의 패키지다')
  })

  it('llms usage matches the cli commands', async () => {
    const t = llmsText(URL_A)
    const usage = t.slice(t.indexOf('## 주요 사용법'), t.indexOf('## API'))
    const commands = [...usage.matchAll(/^- `mintage (\w+)/gm)].map((m) => m[1]).sort()
    expect(commands).toEqual(['capture', 'config', 'init', 'login', 'preset', 'presets', 'pull', 'push', 'status', 'sync', 'template'])
    expect(usage).toContain('--server')
    // sync 는 capture → push → 기다림 → pull 이다.
    expect(usage).toMatch(/`mintage sync`[^\n]*capture[^\n]*push[^\n]*pull/)
    // project/<name> 을 가리키는 설정보다 템플릿을 먼저 업로드해야 한다.
    expect(t).toMatch(/project\/<name>[^\n]*먼저 업로드해야/)
  })

  it('llms lists exactly the registered api routes', async () => {
    const app = appFor(URL_A)
    const registered = new Set(
      app.routes.filter((r) => r.method !== 'ALL' && r.path.startsWith('/api/')).map((r) => `${r.method} ${r.path}`),
    )
    // 옛 주소는 한 문단으로만 알린다. 새 주소와 짝이 맞는지는 orgs.test.ts 가 본다.
    for (const route of oldRoutes(app)) registered.delete(route)
    // 한 줄에 여럿을 적을 수 있다. 첫 `: ` 앞이 주소이고 뒤는 설명이다.
    const heads = [...llmsText(URL_A).matchAll(/^- (`[A-Z]+ \/api\/.*?`): /gm)].map((m) => m[1]!)
    const documented = new Set(
      heads.flatMap((head) => [...head.matchAll(/`(GET|PUT|POST|DELETE|PATCH) (\/api\/\S*?)`/g)].map((m) => `${m[1]} ${m[2]}`)),
    )
    expect(registered.size).toBeGreaterThan(40)
    expect(documented).toEqual(registered)
  })
})
