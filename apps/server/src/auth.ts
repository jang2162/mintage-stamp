import { createHash, timingSafeEqual } from 'node:crypto'
import type { ApiError } from '@mintage/core'
import type { Context, MiddlewareHandler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { AppDeps } from './app.ts'
import { findActiveByHash, type Scope } from './repo/tokens.ts'

export type { Scope }

export type AppEnv = {
  Variables: {
    deps: Required<Pick<AppDeps, 'config' | 'db'>> & Pick<AppDeps, 'blobs' | 'queue'>
    /** requireScope 를 지난 요청의 토큰 id. 관리자 토큰은 tokens 에 없어 null 이다. */
    tokenId: string | null
  }
}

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

export function requireScope(need: Scope): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const m = /^Bearer (\S+)$/.exec(c.req.header('Authorization') ?? '')
    if (!m) return apiError(c, 401, 'unauthorized', '인증이 필요하다')
    const token = m[1]!
    const { config, db } = c.get('deps')
    let have: Scope | undefined
    let tokenId: string | null = null
    if (safeEqual(token, config.adminToken)) have = 'admin'
    else {
      const row = findActiveByHash(db, sha256Token(token))
      have = row?.scope
      tokenId = row?.id ?? null
    }
    if (!have) return apiError(c, 401, 'unauthorized', '토큰이 올바르지 않다')
    if (!scopeAllows(have, need)) return apiError(c, 403, 'forbidden', `${need} 범위가 필요하다`)
    c.set('tokenId', tokenId)
    await next()
  }
}
