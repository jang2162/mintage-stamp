import { createHash, timingSafeEqual } from 'node:crypto'
import type { Context, MiddlewareHandler } from 'hono'
import { getCookie } from 'hono/cookie'
import type { RouteDeps } from './app.ts'
import type { BlobStore } from './blobs.ts'
import { isValid, sha256Session } from './repo/sessions.ts'
import { needsTouch, type Scope, type TokenRow } from './repo/tokens.ts'
import { apiError } from './http/shape.ts'
import type { Tenant } from './tenant.ts'

export type { Scope }

/** 요청이 다루는 조직. 조직의 데이터와 파일에 닿는 길은 이것뿐이다. */
export type Org = Tenant & { readonly blobs: BlobStore }

/** row 는 발급한 토큰일 때만 있다. 관리자 토큰과 웹 세션은 admin 이고 모든 프로젝트다. */
type Principal = { scope: Scope; row: TokenRow | undefined }

export type AppEnv = {
  Variables: {
    /** 이 요청의 조직. `http/org.ts` 만 넣는다. 거기를 거치지 않은 라우트에는 없다. */
    org: Org
    deps: RouteDeps
    /** mountCore 가 넣는다. */
    requestId: string
    /** 로그인을 확인한 결과. requireLogin 이 넣는다. */
    principal: Principal | undefined
    /** requireScope 를 지난 요청의 토큰 id. 관리자 토큰·웹 세션은 tokens 에 없어 null 이다. */
    tokenId: string | null
    /** requireScope 를 지난 요청의 토큰이 묶인 프로젝트. 모든 프로젝트 토큰·관리자 토큰·웹 세션은 null 이다. */
    tokenProject: string | null
  }
}

/**
 * 라우트가 다루는 대상.
 * - project: 경로의 :p 프로젝트. 토큰의 project 가 null 이거나 :p 와 같아야 한다.
 * - global-read: 전역 읽기(프리셋 등). 프로젝트 토큰도 된다.
 * - global-write: 전역 쓰기와 프로젝트 만들기·전역 blob. 모든 프로젝트 토큰(project === null)만 된다.
 */
export type Target = 'project' | 'global-read' | 'global-write'

const RANK: Record<Scope, number> = { read: 0, push: 1, admin: 2 }

export function scopeAllows(have: Scope, need: Scope): boolean {
  return RANK[have] >= RANK[need]
}

/** 길이가 다르면 같은 길이 더미와 비교한 뒤 거짓을 돌려준다(길이 정보로 시간차를 만들지 않는다). */
export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  if (x.length !== y.length) {
    timingSafeEqual(x, x)
    return false
  }
  return timingSafeEqual(x, y)
}

export const sha256Token = (token: string): string => createHash('sha256').update(token).digest('hex')

export const SESSION_COOKIE = 'mintage_session'

/** 쿠키의 세션 id 가 살아 있는 세션인지 본다. 쿠키가 없거나 비었으면 거짓. */
export async function hasValidSession(c: Context<AppEnv>): Promise<boolean> {
  const id = getCookie(c, SESSION_COOKIE)
  return !!id && (await isValid(c.get('deps').server, sha256Session(id)))
}

/**
 * 쿠키 인증 쓰기의 CSRF 검사. Origin 이 서버 자신(이 요청이 닿은 scheme://host 이거나 PUBLIC_URL)이고
 * X-Mintage-Client: web 이 있어야 한다. Origin 이 없으면 거부한다.
 */
function passesCsrf(c: Context<AppEnv>): boolean {
  if (c.req.header('X-Mintage-Client') !== 'web') return false
  const origin = c.req.header('Origin')
  if (!origin) return false
  return origin === new URL(c.req.url).origin || origin === new URL(c.get('deps').config.publicUrl).origin
}

/**
 * Authorization 헤더가 있으면 Bearer 토큰으로, 없으면 mintage_session 쿠키로 인증한다. 거절하면 그 답을 돌려준다.
 * 웹 세션은 관리 토큰과 같은 admin + 모든 프로젝트이고, GET·HEAD 가 아니면 CSRF 검사를 거친다.
 */
async function authenticate(c: Context<AppEnv>): Promise<Principal | Response> {
  const auth = c.req.header('Authorization')
  if (auth === undefined) {
    if (!(await hasValidSession(c))) return apiError(c, 401, 'unauthorized', '로그인이 필요합니다')
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && !passesCsrf(c)) {
      return apiError(c, 403, 'csrf', '웹 화면에서 보낸 요청이 아닙니다')
    }
    return { scope: 'admin', row: undefined }
  }
  const token = /^Bearer (\S+)$/.exec(auth)?.[1]
  if (!token) return apiError(c, 401, 'unauthorized', '로그인이 필요합니다')
  const { config, tokens } = c.get('deps')
  if (safeEqual(token, config.adminToken)) return { scope: 'admin', row: undefined }
  const row = await tokens.find(sha256Token(token))
  return row ? { scope: row.scope, row } : apiError(c, 401, 'unauthorized', '토큰이 올바르지 않습니다')
}

/** 로그인만 본다. 새 주소에서 조직을 확인하기 전에 건다. */
export const requireLogin: MiddlewareHandler<AppEnv> = async (c, next) => {
  const principal = await authenticate(c)
  if (principal instanceof Response) return principal
  c.set('principal', principal)
  await next()
}

/** 로그인(아직 보지 않았으면), 프로젝트, 범위의 순서로 본다. 이 순서가 어느 오류를 받는지를 정한다. */
export function requireScope(need: Scope, target: Target): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    // 조직을 확인하지 않은 라우트가 조용히 열리지 않게 한다.
    if (!c.get('org')) throw new Error(`조직을 확인하지 않은 라우트다: ${c.req.method} ${c.req.path}`)
    const principal = c.get('principal') ?? (await authenticate(c))
    if (principal instanceof Response) return principal
    const { scope, row } = principal
    const project = row?.project ?? null
    // 프로젝트가 맞지 않으면 범위와 상관없이 거부한다(남의 프로젝트에 무엇이 되는지 알리지 않는다).
    if (project !== null) {
      if (target === 'global-write') return apiError(c, 403, 'forbidden_project', '모든 프로젝트에 쓸 수 있는 토큰이 필요합니다')
      if (target === 'project' && c.req.param('p') !== project) {
        return apiError(c, 403, 'forbidden_project', `이 토큰은 ${project} 프로젝트에만 쓸 수 있습니다`)
      }
    }
    if (!scopeAllows(scope, need)) return apiError(c, 403, 'forbidden', `${need} 범위의 토큰이 필요합니다`)
    if (row && needsTouch(row)) await c.get('deps').tokens.touch(row)
    c.set('tokenId', row?.id ?? null)
    c.set('tokenProject', project)
    await next()
  }
}
