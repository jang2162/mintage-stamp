import { createHash, timingSafeEqual } from 'node:crypto'
import { DEFAULT_ORG_ID } from '@sillplate/config'
import type { ApiError } from '@mintage/core'
import type { Context, MiddlewareHandler } from 'hono'
import { getCookie } from 'hono/cookie'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { AppDeps } from './app.ts'
import type { BlobStore } from './blobs.ts'
import { isValid, sha256Session } from './repo/sessions.ts'
import { findActiveByHash, needsTouch, touch, type Scope, type TokenRow } from './repo/tokens.ts'
import type { Tenant } from './tenant.ts'

export type { Scope }

/** 요청이 다루는 조직. 조직의 데이터와 파일에 닿는 길은 이것뿐이다. */
export type Org = Tenant & { readonly blobs: BlobStore }

export type AppEnv = {
  Variables: {
    /** requireScope 가 넣는다. 조직이 하나인 동안 언제나 기본 조직이다. */
    org: Org
    deps: Required<AppDeps>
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

export function apiError(
  c: Context,
  status: ContentfulStatusCode,
  code: string,
  message: string,
  issues?: { path: string; message: string }[],
) {
  const body: ApiError = { error: issues ? { code, message, issues } : { code, message } }
  return c.json(body, status)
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
  return !!id && (await isValid(c.get('deps').db.server, sha256Session(id)))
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
 * Authorization 헤더가 있으면 Bearer 토큰으로, 없으면 mintage_session 쿠키로 인증한다.
 * 웹 세션은 관리 토큰과 같은 admin + 모든 프로젝트이고, GET·HEAD 가 아니면 CSRF 검사를 거친다.
 */
export function requireScope(need: Scope, target: Target): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const { config, db, blobs } = c.get('deps')
    const tenant = db.tenant(DEFAULT_ORG_ID)
    c.set('org', { ...tenant, blobs: blobs.forOrg(tenant.orgId) })
    const auth = c.req.header('Authorization')
    if (auth === undefined) {
      if (!(await hasValidSession(c))) return apiError(c, 401, 'unauthorized', '인증이 필요하다')
      if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && !passesCsrf(c)) {
        return apiError(c, 403, 'csrf', '웹 화면에서 보낸 요청이 아니다')
      }
      c.set('tokenId', null)
      c.set('tokenProject', null)
      return next()
    }
    const m = /^Bearer (\S+)$/.exec(auth)
    if (!m) return apiError(c, 401, 'unauthorized', '인증이 필요하다')
    const token = m[1]!
    let have: Scope | undefined
    let row: TokenRow | undefined
    if (safeEqual(token, config.adminToken)) have = 'admin'
    else {
      row = await tenant.run((t) => findActiveByHash(t, sha256Token(token)))
      have = row?.scope
    }
    if (!have) return apiError(c, 401, 'unauthorized', '토큰이 올바르지 않다')
    const project = row?.project ?? null
    // 프로젝트가 맞지 않으면 범위와 상관없이 거부한다(남의 프로젝트에 무엇이 되는지 알리지 않는다).
    if (project !== null) {
      if (target === 'global-write') return apiError(c, 403, 'forbidden_project', '모든 프로젝트 토큰이 필요하다')
      if (target === 'project' && c.req.param('p') !== project) {
        return apiError(c, 403, 'forbidden_project', `이 토큰은 ${project} 프로젝트 전용이다`)
      }
    }
    if (!scopeAllows(have, need)) return apiError(c, 403, 'forbidden', `${need} 범위가 필요하다`)
    const used = row
    if (used && needsTouch(used)) await tenant.run((t) => touch(t, used))
    c.set('tokenId', row?.id ?? null)
    c.set('tokenProject', project)
    await next()
  }
}
