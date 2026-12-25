import { DEFAULT_ORG_ID, DEFAULT_ORG_SLUG } from '@sillplate/config'
import { Hono } from 'hono'
import type { MiddlewareHandler } from 'hono'
import { requireLogin, type AppEnv, type Org } from '../auth.ts'
import { apiError } from './shape.ts'

/**
 * 조직 데이터의 라우트를 붙이는 유일한 길. Hono 에는 조직 전체에 거는 미들웨어를 둘 자리가 없어 리소스마다 건다.
 * 이 함수들을 거치지 않은 라우트는 `org` 가 없어 `requireScope` 가 던진다(500). 빠뜨려도 열리지 않는다.
 */

/** 주소의 slug 로 조직을 찾는다. 없거나 볼 수 없으면 undefined. */
export type ResolveOrg = (slug: string) => string | undefined
export const defaultOrgOnly: ResolveOrg = (slug) => (slug === DEFAULT_ORG_SLUG ? DEFAULT_ORG_ID : undefined)

export type OrgAccess = { orgOf: (orgId: string) => Org; resolveOrg: ResolveOrg }

/** 라우트를 리소스의 주소 아래 상대 경로로 등록한 앱을 만든다. 부를 때마다 새것이어야 한다. */
type Routes = () => Hono<AppEnv>

const collect = (guards: MiddlewareHandler<AppEnv>[], routes: Routes[]): Hono<AppEnv> => {
  const app = new Hono<AppEnv>()
  for (const guard of guards) app.use('*', guard)
  for (const make of routes) app.route('/', make())
  return app
}

/** 새 주소. 로그인하지 않았으면 조직이 있는지와 상관없이 401, 볼 수 없는 조직이면 404 다. */
export function orgResource({ orgOf, resolveOrg }: OrgAccess, routes: Routes[]): Hono<AppEnv> {
  const checkOrg: MiddlewareHandler<AppEnv> = async (c, next) => {
    const orgId = resolveOrg(c.req.param('orgSlug') ?? '')
    // 다른 404 와 구별되지 않게 한다. 조직이 있는지 알려 주지 않는다.
    if (!orgId) return apiError(c, 404, 'not_found', '찾을 수 없습니다.')
    c.set('org', orgOf(orgId))
    await next()
  }
  return collect([requireLogin, checkOrg], routes)
}

/** RFC 9745. 0.2.0 에서 새 주소가 생긴 날이다. */
const DEPRECATED_AT = '@1798156800'
const PREFIX = '/api/v1'

/** 0.1.0 의 주소. 언제나 기본 조직이다. 1.0.0 에서 지운다. */
export function legacyResource({ orgOf }: OrgAccess, routes: Routes[]): Hono<AppEnv> {
  const deprecated: MiddlewareHandler<AppEnv> = async (c, next) => {
    await next()
    const successor = `${PREFIX}/orgs/${DEFAULT_ORG_SLUG}${new URL(c.req.url).pathname.slice(PREFIX.length)}`
    c.res.headers.set('deprecation', DEPRECATED_AT)
    c.res.headers.append('link', `<${successor}>; rel="successor-version"`)
  }
  return collect([deprecated, inDefaultOrg(orgOf)], routes)
}

/** 조직이 하나인 동안 주소에 조직이 없는 라우트(토큰)도 기본 조직의 것이다. */
export const inDefaultOrg =
  (orgOf: OrgAccess['orgOf']): MiddlewareHandler<AppEnv> =>
  async (c, next) => {
    c.set('org', orgOf(DEFAULT_ORG_ID))
    await next()
  }
