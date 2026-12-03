import { createHash, timingSafeEqual } from 'node:crypto'
import type { ApiError } from '@mintage/core'
import type { Context, MiddlewareHandler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { AppDeps } from './app.ts'
import { findActiveByHash, touch, type Scope, type TokenRow } from './repo/tokens.ts'

export type { Scope }

export type AppEnv = {
  Variables: {
    deps: Required<Pick<AppDeps, 'config' | 'db'>> & Pick<AppDeps, 'blobs' | 'queue'>
    /** requireScope 를 지난 요청의 토큰 id. 관리자 토큰은 tokens 에 없어 null 이다. */
    tokenId: string | null
    /** requireScope 를 지난 요청의 토큰이 묶인 프로젝트. 모든 프로젝트 토큰·관리자 토큰은 null 이다. */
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
function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  if (x.length !== y.length) {
    timingSafeEqual(x, x)
    return false
  }
  return timingSafeEqual(x, y)
}

export const sha256Token = (token: string): string => createHash('sha256').update(token).digest('hex')

export function requireScope(need: Scope, target: Target): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const m = /^Bearer (\S+)$/.exec(c.req.header('Authorization') ?? '')
    if (!m) return apiError(c, 401, 'unauthorized', '인증이 필요하다')
    const token = m[1]!
    const { config, db } = c.get('deps')
    let have: Scope | undefined
    let row: TokenRow | undefined
    if (safeEqual(token, config.adminToken)) have = 'admin'
    else {
      row = findActiveByHash(db, sha256Token(token))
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
    if (row) touch(db, row)
    c.set('tokenId', row?.id ?? null)
    c.set('tokenProject', project)
    await next()
  }
}
