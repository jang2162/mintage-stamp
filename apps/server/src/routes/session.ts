import { randomBytes } from 'node:crypto'
import { Hono, type Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { z } from 'zod'
import { hasValidSession, safeEqual, SESSION_COOKIE, type AppEnv } from '../auth.ts'
import { apiError } from '../http/shape.ts'
import { LoginLimiter } from '../login-limit.ts'
import { create, remove, removeExpired, sha256Session } from '../repo/sessions.ts'

const REMEMBER_SECONDS = 30 * 24 * 60 * 60
const SESSION_SECONDS = 12 * 60 * 60

const Body = z.object({ token: z.string(), remember: z.boolean() })

/**
 * 로그인 제한에 쓰는 클라이언트 IP. 기본은 소켓 주소이고, MINTAGE_TRUST_PROXY=1 이면 X-Forwarded-For 의 맨 오른쪽 값이다
 * (그 값은 바로 앞 프록시가 붙인 것이고, 앞쪽 값은 클라이언트가 위조할 수 있다).
 */
function clientIp(c: Context<AppEnv>): string {
  if (c.get('deps').config.trustProxy) {
    const last = c.req.header('X-Forwarded-For')?.split(',').at(-1)?.trim()
    if (last) return last
  }
  const env = c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined
  return env?.incoming?.socket?.remoteAddress ?? 'unknown'
}

const cookieOptions = (c: Context<AppEnv>) => ({
  httpOnly: true,
  sameSite: 'Strict' as const,
  path: '/',
  secure: c.get('deps').config.publicUrl.startsWith('https://'),
})

export function sessionRoutes(): Hono<AppEnv> {
  const app = new Hono<AppEnv>()
  // createApp 마다 하나다. 같은 프로세스의 앱끼리는 세지 않는다.
  const limiter = new LoginLimiter()

  app.get('/api/v1/session', async (c) => c.json({ authenticated: await hasValidSession(c) }))

  app.post('/api/v1/session', async (c) => {
    const ip = clientIp(c)
    if (limiter.blocked(ip)) return apiError(c, 429, 'too_many_attempts', '로그인에 너무 많이 실패했습니다. 1분 뒤에 다시 시도하세요')
    const parsed = Body.safeParse(await c.req.json().catch(() => undefined))
    if (!parsed.success) return apiError(c, 400, 'invalid_request', 'token(문자열)과 remember(불리언)이 필요합니다')
    const { config, server } = c.get('deps')
    // 웹은 관리 화면이라 관리 토큰으로만 들어온다. 일반 토큰이 유효해도 401 이다.
    if (!safeEqual(parsed.data.token, config.adminToken)) {
      limiter.fail(ip)
      return apiError(c, 401, 'unauthorized', '관리 토큰이 올바르지 않습니다')
    }
    const id = randomBytes(32).toString('base64url')
    const now = new Date()
    const seconds = parsed.data.remember ? REMEMBER_SECONDS : SESSION_SECONDS
    await removeExpired(server, now)
    await create(server, sha256Session(id), now, new Date(now.getTime() + seconds * 1000))
    // 유지하지 않으면 Max-Age 없는 브라우저 세션 쿠키로 두고, 서버 쪽 만료(12시간)가 따로 끊는다.
    setCookie(c, SESSION_COOKIE, id, parsed.data.remember ? { ...cookieOptions(c), maxAge: REMEMBER_SECONDS } : cookieOptions(c))
    return c.body(null, 204)
  })

  app.delete('/api/v1/session', async (c) => {
    const id = getCookie(c, SESSION_COOKIE)
    if (id) await remove(c.get('deps').server, sha256Session(id))
    deleteCookie(c, SESSION_COOKIE, cookieOptions(c))
    return c.body(null, 204)
  })

  return app
}
