import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { createMemoryRouter, Outlet, RouterProvider, type RouteObject } from 'react-router'

import { setLoginRedirect } from '../src/api.ts'
import { UiRoot } from '../src/layout/UiRoot.tsx'

export type Call = { method: string; path: string; search: URLSearchParams; init: RequestInit }
type Handler = (call: Call) => Response | Promise<Response>

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

/** core 의 로그인이 내는 오류. */
export const problem = (status: number, body: object, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify({ type: 'about:blank', title: 'Error', status, requestId: 'test', ...body }), {
    status,
    headers: { 'content-type': 'application/problem+json', ...headers },
  })

export const MINA = { id: 'u1', username: 'mina', name: 'mina', email: null, role: 'admin' }
/** `/api/config` 의 답. 첫 설정을 마친 서버다. */
export const SETUP_DONE = {
  publicUrl: 'http://localhost',
  auth: { setup: { required: false }, methods: ['password'], secondFactors: [], singleAccount: false },
}
export const SIGNED_OUT = { 'GET /api/auth/session': () => problem(401, { code: 'unauthenticated' }) }
/** 따로 주지 않으면 첫 설정을 마친 서버에 mina 가 로그인해 있다. */
const DEFAULTS: Record<string, unknown> = {
  'GET /api/config': SETUP_DONE,
  'GET /api/auth/session': { user: MINA, expiresAt: '2030-01-01T00:00:00Z' },
}

/**
 * 서버가 조직의 주소에서 내는 모양으로 바꾼다. 시험은 배열과 `{ error }` 로 짧게 쓴다.
 * 이 모양이 서버의 실제 답과 같은지는 apps/server/test/shape.test.ts 가 본다.
 */
async function asOrgAnswer(res: Response): Promise<Response> {
  if (!res.headers.get('content-type')?.includes('application/json')) return res
  const body: unknown = await res.clone().json()
  const again = (next: unknown, type: string) =>
    new Response(JSON.stringify(next), { status: res.status, headers: { ...Object.fromEntries(res.headers), 'content-type': type } })
  if (Array.isArray(body)) return again({ data: body, nextCursor: null }, 'application/json')
  if (res.ok || typeof body !== 'object' || body === null || !('error' in body)) return res
  const { error, ...extra } = body as { error: { code: string; message: string; issues?: unknown } }
  const { message, ...rest } = error
  const problem = { ...extra, type: 'about:blank', title: 'Error', status: res.status, requestId: 'test', ...rest, userMessage: message }
  return again(problem, 'application/problem+json')
}

/**
 * `"GET /projects"` 처럼 메서드와 조직의 주소 뒤 경로(검색어 빼고)로 응답을 고르는 가짜 fetch.
 * 로그인은 `"POST /api/auth/sign-in"` 처럼 주소를 다 적는다. 값이 함수가 아니면 JSON 으로 낸다. 없는 경로는 404 다.
 */
export function fakeApi(given: Record<string, unknown>) {
  const calls: Call[] = []
  let routes = { ...DEFAULTS, ...given }
  const fetchMock = vi.fn(async (input: string, init: RequestInit = {}) => {
    const url = new URL(input, 'http://localhost')
    const call: Call = {
      method: init.method ?? 'GET',
      path: url.pathname.replace(/^\/api\/v1(\/orgs\/default)?/, ''),
      search: url.searchParams,
      init,
    }
    calls.push(call)
    const route = routes[`${call.method} ${call.path}`]
    const inOrg = url.pathname.startsWith('/api/v1/orgs/default/')
    // 로그인과 토큰만 조직 없이 부른다. 다른 것을 옛 주소로 부르면 여기서 드러난다.
    if (inOrg === /^\/(api|tokens)(\/|$)/.test(call.path)) throw new Error(`주소가 틀렸다: ${url.pathname}`)
    const missing = () => json({ error: { code: 'not_found', message: `없음: ${call.path}` } }, 404)
    const res = route === undefined ? missing() : typeof route === 'function' ? await (route as Handler)(call) : json(route)
    return inOrg ? asOrgAnswer(res) : res
  })
  vi.stubGlobal('fetch', fetchMock)
  setLoginRedirect(() => {})
  return {
    calls,
    find: (method: string, path: string) => calls.filter((c) => c.method === method && c.path === path),
    /** 서버의 상태가 바뀐 것처럼 답을 바꾼다. */
    set: (more: Record<string, unknown>) => void (routes = { ...routes, ...more }),
  }
}

/** 앱처럼 ui 의 링크가 라우터로 이동하게 화면들을 UiRoot 아래에 둔다. */
export function withUi(children: RouteObject[]): RouteObject[] {
  return [
    {
      element: (
        <UiRoot>
          <Outlet />
        </UiRoot>
      ),
      children,
    },
  ]
}

/** 버튼이 막혔는가. ui 의 확인 창은 포커스를 지키려고 disabled 대신 aria-disabled 로 막는다. */
export const isOff = (button: HTMLElement) => (button as HTMLButtonElement).disabled || button.getAttribute('aria-disabled') === 'true'

/** 화면에 보이지 않는 파일 입력. ui 의 파일 고르기는 단추가 이것을 대신 누른다. */
export function fileInput(container: HTMLElement): HTMLInputElement {
  const inputs = container.querySelectorAll<HTMLInputElement>('input[type="file"]')
  if (inputs.length !== 1) throw new Error(`파일 입력이 ${inputs.length}개다`)
  return inputs[0]!
}

/** 입력의 설명으로 읽히는 글(도움말·오류). */
export const describedText = (el: HTMLElement) =>
  (el.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ')

/**
 * path 에서 시작해 pattern 라우트에 page 를 그린다. extra 는 화면이 옮겨 갈 곳이다.
 * 앱과 같은 data router 라 useBlocker 를 쓰는 화면도 그린다.
 */
export function renderRoute(path: string, pattern: string, page: ReactNode, extra: Record<string, string> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter(
    withUi([{ path: pattern, element: page }, ...Object.entries(extra).map(([p, text]) => ({ path: p, element: <p>{text}</p> }))]),
    { initialEntries: [path] },
  )
  return {
    router,
    client,
    ...render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    ),
  }
}
