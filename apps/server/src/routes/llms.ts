import { Hono } from 'hono'
import type { AppEnv } from '../auth.ts'
import { llmsText } from '../llms.ts'
import { serveIndex } from '../web.ts'

const LINK = '</llms.txt>; rel="alternate"; type="text/markdown"'
const TEXT = 'text/plain; charset=utf-8'

const HTML = `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<title>mintage-stamp</title>
<link rel="alternate" type="text/markdown" href="/llms.txt">
</head>
<body>
<p>에이전트는 이 서비스의 사용법을 <a href="/llms.txt">/llms.txt</a> 에서 읽을 수 있습니다.</p>
<h1>mintage-stamp</h1>
<p>브랜드 에셋을 규격별로 만들어 내는 자체 호스팅 서비스입니다.</p>
</body>
</html>
`

/** Accept 에서 markdown·plain 이 html 보다 높게(같은 q 면 먼저 적힌 쪽) 원해지는지 본다. */
export function prefersText(accept: string | undefined): boolean {
  if (!accept) return false
  let best: { kind: 'text' | 'html'; q: number } | undefined
  for (const part of accept.split(',')) {
    const [type, ...params] = part.trim().toLowerCase().split(';')
    const kind = type === 'text/markdown' || type === 'text/plain' ? 'text' : type === 'text/html' ? 'html' : undefined
    if (!kind) continue
    const qParam = params.map((p) => p.trim()).find((p) => p.startsWith('q='))
    const parsed = qParam ? Number(qParam.slice(2)) : 1
    const q = Number.isNaN(parsed) ? 1 : parsed
    if (q <= 0) continue
    if (!best || q > best.q) best = { kind, q }
  }
  return best?.kind === 'text'
}

export function llmsRoutes(): Hono<AppEnv> {
  const app = new Hono<AppEnv>()
  app.get('/llms.txt', (c) => c.body(llmsText(c.get('deps').config.publicUrl), 200, { 'content-type': TEXT }))
  app.get('/', async (c) => {
    const headers = { Link: LINK, Vary: 'Accept' }
    if (prefersText(c.req.header('accept'))) {
      return c.body(llmsText(c.get('deps').config.publicUrl), 200, { ...headers, 'content-type': TEXT })
    }
    const { webDir } = c.get('deps').config
    if (webDir) return serveIndex(webDir, c, headers)
    return c.body(HTML, 200, { ...headers, 'content-type': 'text/html; charset=utf-8' })
  })
  return app
}
