import { readFile, realpath, stat } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { Hono, type Context } from 'hono'
import type { AppEnv } from './auth.ts'

const SECURITY_HEADERS: Record<string, string> = {
  'content-security-policy':
    "default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' blob: data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
  'x-frame-options': 'DENY',
  'referrer-policy': 'same-origin',
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
}

const ALTERNATE = '<link rel="alternate" type="text/markdown" href="/llms.txt">'
// 속성 순서·`/>` 처럼 모양이 달라도 llms.txt 를 가리키는 alternate 링크면 있는 것으로 본다.
const HAS_ALTERNATE = /<link\b(?=[^>]*\brel="alternate")[^>]*\bhref="\/llms\.txt"/
const IMMUTABLE = 'public, max-age=31536000, immutable'

/** 인코딩을 한 번 풀기 전후 어느 쪽이든 NUL·역슬래시·`..` 조각이 있으면 index 로 속이지 않고 404 로 보낸다. */
function isSuspicious(path: string): boolean {
  let decoded = path
  try {
    decoded = decodeURIComponent(path)
  } catch {
    return true
  }
  return [path, decoded].some((p) => p.includes('\0') || p.includes('\\') || p.split('/').includes('..'))
}

/** 웹 루트 안의 실제 파일 경로. 루트를 벗어나거나(심볼릭 링크 포함) 파일이 아니면 undefined. */
async function resolveInside(root: string, realRoot: string, urlPath: string): Promise<string | undefined> {
  let decoded: string
  try {
    decoded = decodeURIComponent(urlPath)
  } catch {
    return undefined
  }
  if (decoded.includes('\0')) return undefined
  const full = resolve(root, '.' + decoded)
  if (full !== root && !full.startsWith(root + sep)) return undefined
  try {
    // 링크를 풀어 본 실제 위치도 루트 안이어야 한다.
    const real = await realpath(full)
    if (!real.startsWith(realRoot + sep)) return undefined
    if (!(await stat(real)).isFile()) return undefined
    return real
  } catch {
    return undefined
  }
}

export async function serveIndex(webDir: string, c: Context<AppEnv>, extra: Record<string, string> = {}): Promise<Response> {
  let html = await readFile(resolve(webDir, 'index.html'), 'utf8')
  // 에이전트가 HTML 에서도 llms.txt 를 찾게, 빌드 결과에 링크가 없으면 넣는다.
  if (!HAS_ALTERNATE.test(html) && html.includes('</head>')) html = html.replace('</head>', `${ALTERNATE}\n</head>`)
  return c.body(html, 200, {
    ...SECURITY_HEADERS,
    'content-type': TYPES['.html']!,
    'cache-control': 'no-cache',
    ...extra,
  })
}

/** 빌드한 웹 앱을 내보낸다. API·llms.txt 는 건드리지 않고 그 밖의 GET 은 파일 또는 index.html 이다. */
export function webRoutes(webDir: string): Hono<AppEnv> {
  const root = resolve(webDir)
  const realRootPromise = realpath(root).catch(() => root)
  const app = new Hono<AppEnv>()
  app.get('*', async (c, next) => {
    const path = c.req.path
    if (path === '/' || path.startsWith('/api/') || path === '/llms.txt') return next()
    const file = await resolveInside(root, await realRootPromise, path)
    if (file) {
      const immutable = path.startsWith('/assets/')
      return c.body(await readFile(file), 200, {
        ...SECURITY_HEADERS,
        'content-type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
        'cache-control': immutable ? IMMUTABLE : 'no-cache',
      })
    }
    // 없는 자산을 index.html 로 속이지 않는다.
    if (path.startsWith('/assets/')) return next()
    if (isSuspicious(path)) return next()
    return serveIndex(root, c)
  })
  return app
}
