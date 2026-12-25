import { ORG_BASE, readApiError } from '@mintage/core/light'
import type { ApiError, ListResponse } from '@mintage/core/light'

import { t } from './strings.ts'

/** 로그인과 토큰만 조직 없이 부른다. 나머지 path(`/projects` 등)는 조직의 주소 뒤에 붙는다. */
const WITHOUT_ORG = /^\/(session|tokens)(\/|$)/

// 로그인 요청 자체의 401 은 「토큰이 틀렸다」이지 「세션이 끝났다」가 아니라서 로그인으로 보내지 않는다.
const SESSION_PATH = '/session'
const RETURN_KEY = 'mintage.returnTo'

export type ApiErrorBody = ApiError & Record<string, unknown>

/** 실패한 API 요청. body 는 서버의 오류를 한 모양으로 읽은 것이다(`readApiError`). 412 의 판 정보 같은 덧붙은 필드도 담는다. */
export class ApiRequestError extends Error {
  readonly status: number
  readonly body: ApiErrorBody

  constructor(status: number, body: ApiErrorBody) {
    super(body.error.message)
    this.name = 'ApiRequestError'
    this.status = status
    this.body = body
  }
}

export type RequestOptions = { body?: unknown; bytes?: Blob; headers?: Record<string, string>; signal?: AbortSignal }

let loginRedirect: (to: string) => void = (to) => window.location.assign(to)

/** 401 때 로그인 화면으로 옮기는 방법을 바꾼다. 앱은 라우터의 navigate 를 넣어 새로고침 없이 옮긴다. */
export function setLoginRedirect(fn: (to: string) => void): void {
  loginRedirect = fn
}

function safeReturnPath(path: string | null): string | null {
  // `//host` 는 다른 출처로 나가는 주소라 받지 않는다.
  if (!path || !path.startsWith('/') || path.startsWith('//') || path.startsWith('/login')) return null
  return path
}

/** 세션이 끝났을 때: 지금 경로를 기억해 두고 로그인으로 보낸다. */
export function onUnauthorized(): void {
  const { pathname, search, hash } = window.location
  const here = safeReturnPath(pathname + search + hash)
  if (here) {
    try {
      sessionStorage.setItem(RETURN_KEY, here)
    } catch {
      // 저장소를 못 쓰는 브라우저면 로그인 뒤 목록으로 간다.
    }
  }
  loginRedirect('/login')
}

/** 로그인 뒤 돌아갈 경로를 꺼낸다(한 번 꺼내면 지운다). */
export function takeReturnPath(): string | null {
  try {
    const path = sessionStorage.getItem(RETURN_KEY)
    sessionStorage.removeItem(RETURN_KEY)
    return safeReturnPath(path)
  } catch {
    return null
  }
}

/** path 의 실제 주소. img·a 의 href 처럼 fetch 를 거치지 않는 자리에도 쓴다. */
export function apiUrl(path: string): string {
  return (WITHOUT_ORG.test(path) ? '/api/v1' : ORG_BASE) + path
}

async function errorBody(res: Response): Promise<ApiErrorBody> {
  const text = await res.text().catch(() => '')
  try {
    const error = readApiError(JSON.parse(text))
    if (error) return error
  } catch {
    // 프록시가 낸 HTML 같은 것이다. 아래에서 감싼다.
  }
  return { error: { code: `http_${res.status}`, message: text.trim() || res.statusText || `HTTP ${res.status}` } }
}

async function send(method: string, path: string, opts: RequestOptions = {}): Promise<Response> {
  const headers = new Headers(opts.headers)
  let body: BodyInit | undefined
  if (opts.bytes) {
    body = opts.bytes
    if (!headers.has('Content-Type') && opts.bytes.type) headers.set('Content-Type', opts.bytes.type)
  } else if (opts.body !== undefined) {
    body = JSON.stringify(opts.body)
    headers.set('Content-Type', 'application/json')
  }
  // 서버의 CSRF 검사는 쿠키로 인증된 GET·HEAD 외 요청에 이 헤더를 요구한다.
  if (method !== 'GET' && method !== 'HEAD') headers.set('X-Mintage-Client', 'web')

  const res = await fetch(apiUrl(path), { method, headers, body, credentials: 'same-origin', signal: opts.signal }).catch(
    (err: unknown) => {
      // 끊긴 연결의 브라우저 문구(「Failed to fetch」)를 화면에 내지 않는다. 취소는 그대로 던진다.
      throw opts.signal?.aborted ? err : new Error(t('error.network'), { cause: err })
    },
  )
  if (res.ok) return res
  if (res.status === 401 && path !== SESSION_PATH) onUnauthorized()
  throw new ApiRequestError(res.status, await errorBody(res))
}

async function parse<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T
  const type = res.headers.get('content-type') ?? ''
  if (type.includes('application/json')) return (await res.json()) as T
  return (await res.text()) as T
}

/** 같은 출처로 API 를 부른다. 성공하면 JSON(또는 글자, 204 면 undefined), 실패하면 ApiRequestError 를 던진다. */
export async function request<T>(method: string, path: string, opts?: RequestOptions): Promise<T> {
  return parse<T>(await send(method, path, opts))
}

/** 조직의 목록을 GET 한다. 서버가 나눠 주면 끝까지 받아 한 배열로 돌려준다. */
export async function requestList<T>(path: string): Promise<T[]> {
  const items: T[] = []
  let cursor: string | null = null
  do {
    const query: string = cursor === null ? '' : `?cursor=${encodeURIComponent(cursor)}`
    const page: ListResponse<T> = await request<ListResponse<T>>('GET', path + query)
    items.push(...page.data)
    cursor = page.nextCursor
  } while (cursor !== null)
  return items
}

/** GET 하고 ETag 도 함께 돌려준다. 저장할 때 If-Match 로 되보낸다. */
export async function requestWithEtag<T>(path: string): Promise<{ data: T; etag: string | null }> {
  const res = await send('GET', path)
  return { data: await parse<T>(res), etag: res.headers.get('ETag') }
}

/** 바이트로 받는 요청(미리보기 PNG 등). 응답 헤더도 함께 돌려준다. 실패는 request 와 같다. */
export async function requestBlob(method: string, path: string, opts?: RequestOptions): Promise<{ blob: Blob; headers: Headers }> {
  const res = await send(method, path, opts)
  return { blob: await res.blob(), headers: res.headers }
}
