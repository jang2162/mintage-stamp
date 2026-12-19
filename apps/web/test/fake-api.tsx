import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { createMemoryRouter, RouterProvider } from 'react-router'

import { setLoginRedirect } from '../src/api.ts'

export type Call = { method: string; path: string; search: URLSearchParams; init: RequestInit }
type Handler = (call: Call) => Response | Promise<Response>

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

/**
 * `"GET /projects"` 처럼 메서드와 API_BASE 뒤 경로(검색어 빼고)로 응답을 고르는 가짜 fetch.
 * 값이 함수가 아니면 JSON 으로 낸다. 없는 경로는 404 다.
 */
export function fakeApi(routes: Record<string, unknown>) {
  const calls: Call[] = []
  const fetchMock = vi.fn(async (input: string, init: RequestInit = {}) => {
    const url = new URL(input, 'http://localhost')
    const call: Call = { method: init.method ?? 'GET', path: url.pathname.replace(/^\/api\/v1/, ''), search: url.searchParams, init }
    calls.push(call)
    const route = routes[`${call.method} ${call.path}`]
    if (route === undefined) return json({ error: { code: 'not_found', message: `없음: ${call.path}` } }, 404)
    return typeof route === 'function' ? (route as Handler)(call) : json(route)
  })
  vi.stubGlobal('fetch', fetchMock)
  setLoginRedirect(() => {})
  return { calls, find: (method: string, path: string) => calls.filter((c) => c.method === method && c.path === path) }
}

/**
 * path 에서 시작해 pattern 라우트에 page 를 그린다. extra 는 화면이 옮겨 갈 곳이다.
 * 앱과 같은 data router 라 useBlocker 를 쓰는 화면도 그린다.
 */
export function renderRoute(path: string, pattern: string, page: ReactNode, extra: Record<string, string> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter(
    [{ path: pattern, element: page }, ...Object.entries(extra).map(([p, text]) => ({ path: p, element: <p>{text}</p> }))],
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
