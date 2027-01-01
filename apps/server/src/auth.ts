import { createHash } from 'node:crypto'
import { sessionOf } from '@sillplate/auth/hono'
import type { Context, MiddlewareHandler } from 'hono'
import type { RouteDeps } from './app.ts'
import type { BlobStore } from './blobs.ts'
import { needsTouch, type Scope, type TokenRow } from './repo/tokens.ts'
import { apiError } from './http/shape.ts'
import type { Tenant } from './tenant.ts'

export type { Scope }

/** 요청이 다루는 조직. 조직의 데이터와 파일에 닿는 길은 이것뿐이다. */
export type Org = Tenant & { readonly blobs: BlobStore }

/**
 * 누가 보낸 요청인가. row 는 발급한 토큰일 때만 있다.
 * 웹 세션과 0.2.x 의 관리자 토큰은 모든 프로젝트를 다루고, 토큰을 발급하고 폐기할 수 있다. 발급한 토큰은 admin 이어도 못 한다.
 */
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
    /** requireScope 를 지난 요청의 토큰 id. 웹 세션과 이전 관리자 토큰은 tokens 에 없어 null 이다. */
    tokenId: string | null
    /** requireScope 를 지난 요청의 토큰이 묶인 프로젝트. 모든 프로젝트 토큰과 웹 세션은 null 이다. */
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

export const sha256Token = (token: string): string => createHash('sha256').update(token).digest('hex')

/**
 * Authorization 헤더가 있으면 Bearer 토큰으로, 없으면 세션 쿠키로 인증한다. 거절하면 그 답을 돌려준다.
 * 상태를 바꾸는 요청이 다른 화면에서 왔으면 `sessionOf` 가 403 을 던진다(`coreProblem` 이 옮긴다).
 */
async function authenticate(c: Context<AppEnv>): Promise<Principal | Response> {
  const { auth, tokens, previousAdminToken } = c.get('deps')
  const header = c.req.header('Authorization')
  if (header === undefined) {
    const session = await sessionOf(auth, c)
    if (!session) return apiError(c, 401, 'unauthorized', '로그인이 필요합니다')
    return { scope: session.user.role === 'admin' ? 'admin' : 'read', row: undefined }
  }
  const token = /^Bearer (\S+)$/.exec(header)?.[1]
  if (!token) return apiError(c, 401, 'unauthorized', '로그인이 필요합니다')
  const row = await tokens.find(sha256Token(token))
  if (row) return { scope: row.scope, row }
  const verdict = await previousAdminToken.use(token)
  if (verdict === 'ok') return { scope: 'admin', row: undefined }
  const message =
    verdict === 'expired' ? '이전 관리자 토큰이 만료되었습니다. 웹의 토큰 화면에서 새 토큰을 발급하세요' : '토큰이 올바르지 않습니다'
  return apiError(c, 401, 'unauthorized', message)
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

/** 토큰을 발급하고 폐기하는 라우트에 `requireScope` 다음으로 건다. 새어 나간 토큰으로 새 토큰을 만들어 두면 폐기해도 소용이 없다. */
export const refuseIssuedToken: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.get('tokenId') !== null) {
    return apiError(c, 403, 'forbidden', '토큰으로는 토큰을 발급하거나 폐기할 수 없습니다. 웹의 토큰 화면에서 하세요')
  }
  await next()
}
