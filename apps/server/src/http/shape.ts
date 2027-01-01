import type { ApiError } from '@mintage/core'
import { HttpProblem, toProblemBody } from '@sillplate/http'
import type { Context } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'

/**
 * 답의 모양. 라우트는 같은 함수를 새 주소와 옛 주소에 함께 등록하고, 모양은 여기서 주소를 보고 고른다.
 *
 * - 새 주소(`/api/v1/orgs/…`)와 core 의 경로: 목록은 `{ data, nextCursor }`, 오류는 `application/problem+json`
 * - 그 밖: 0.1.0 의 모양. 목록은 배열, 오류는 `{ error: { code, message, issues } }`. 1.0.0 에서 조직 데이터의 것을 지운다
 */

const CORE_PATHS = new Set(['/health', '/ready', '/api/config'])

const isCorePath = ({ path }: Context['req']): boolean => CORE_PATHS.has(path) || path.startsWith('/api/auth/')

/** 404 처럼 라우트가 정해지지 않은 답도 있어 주소만 보고 정한다. */
const isNewShape = (c: Context): boolean => {
  const { path } = c.req
  return path === '/api/v1/orgs' || path.startsWith('/api/v1/orgs/') || isCorePath(c.req)
}

/** 옛 코드 가운데 core 의 공통 코드로 바뀌는 것. 나머지는 이름이 같다. */
const RENAMED: Record<string, { code: string; title: string; reason?: string }> = {
  invalid_request: { code: 'validation_failed', title: 'Validation failed' },
  unauthorized: { code: 'unauthenticated', title: 'Authentication required' },
  forbidden: { code: 'permission_denied', title: 'Permission denied' },
  busy: { code: 'unavailable', title: 'Service unavailable', reason: 'busy' },
  internal: { code: 'internal_error', title: 'Internal server error' },
  http_error: { code: 'bad_request', title: 'Bad request' },
}

const titleOf = (code: string): string => (code.charAt(0).toUpperCase() + code.slice(1)).replaceAll('_', ' ')

export function problemResponse(c: Context, problem: HttpProblem, headers: Record<string, string> = {}): Response {
  const { status, body } = toProblemBody(problem, { requestId: c.get('requestId') })
  return c.body(JSON.stringify(body), status as ContentfulStatusCode, { ...headers, 'content-type': 'application/problem+json' })
}

type Issue = { path: string; message: string }

/** 라우트가 내는 모든 오류. code 는 0.1.0 의 이름으로 준다. extra 는 두 모양 모두 본문의 맨 위에 싣는다. */
export function apiError(
  c: Context,
  status: ContentfulStatusCode,
  code: string,
  message: string,
  issues?: Issue[],
  opts: { extra?: Record<string, unknown>; headers?: Record<string, string> } = {},
): Response {
  if (!isNewShape(c)) {
    const body: ApiError = { error: issues ? { code, message, issues } : { code, message } }
    return c.json({ ...body, ...opts.extra }, status, opts.headers)
  }
  const common = RENAMED[code] ?? { code, title: titleOf(code) }
  const extensions = { ...opts.extra, ...(issues ? { issues } : {}) }
  return problemResponse(c, new HttpProblem({ ...common, status, userMessage: message, extensions }), opts.headers)
}

/** core 의 로그인이 던진 오류. core 의 주소에서는 그대로 답하고, 이 앱의 주소에서는 이 앱의 코드와 문구로 바꾼다. */
export function coreProblem(c: Context, problem: HttpProblem): Response {
  if (!isCorePath(c.req)) {
    if (problem.reason === 'cross_origin') return apiError(c, 403, 'csrf', '웹 화면에서 보낸 요청이 아닙니다')
    if (problem.status === 401) return apiError(c, 401, 'unauthorized', '로그인이 필요합니다')
  }
  return problemResponse(c, problem, problem.headers)
}

/** 나눠 주지 않는 목록. */
export const listJson = (c: Context, items: unknown[]): Response => c.json(isNewShape(c) ? { data: items, nextCursor: null } : items)

const DEFAULT_LIMIT = 50
const MAX_LIMIT = 200

/** cursor 는 앞 쪽 마지막 줄의 자리. */
export type Page = { limit: number; cursor: string | undefined }

/**
 * 계속 쌓이는 목록. 새 주소에서는 `limit`, `cursor` 를 받아 나눠 주고, 옛 주소에서는 예전처럼 모두 준다.
 * read 는 `limit` 보다 하나 더 읽어야 한다. 다음 쪽이 있는지 그것으로 안다.
 */
export async function pagedJson<Row>(
  c: Context,
  opts: { cursor: RegExp; read: (page?: Page) => Promise<Row[]>; cursorOf: (row: Row) => string; item: (row: Row) => unknown },
): Promise<Response> {
  if (!isNewShape(c)) return c.json((await opts.read()).map(opts.item))
  const rawLimit = c.req.query('limit') ?? String(DEFAULT_LIMIT)
  const limit = Number(rawLimit)
  if (!/^[1-9]\d{0,2}$/.test(rawLimit) || limit > MAX_LIMIT) {
    return apiError(c, 400, 'invalid_request', `limit은 1~${MAX_LIMIT}의 정수여야 합니다`)
  }
  const cursor = c.req.query('cursor')
  if (cursor !== undefined && !opts.cursor.test(cursor)) {
    return apiError(c, 400, 'invalid_request', 'cursor가 올바르지 않습니다. 이전 응답의 nextCursor를 그대로 사용하세요')
  }
  const rows = await opts.read({ limit, cursor })
  const page = rows.slice(0, limit)
  const last = page.at(-1)
  return c.json({ data: page.map(opts.item), nextCursor: rows.length > limit && last ? opts.cursorOf(last) : null })
}
