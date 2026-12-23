import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createMemoryRouter, RouterProvider } from 'react-router'

import { routes } from '../src/app.tsx'
import { fakeApi, json } from './fake-api.tsx'

afterEach(() => vi.unstubAllGlobals())

const appSource = resolve(dirname(fileURLToPath(import.meta.url)), '../src/app.tsx')

test('pages behind the shell are split into lazy chunks', () => {
  // 정적으로 가져오면 모든 화면이 첫 청크에 들어가 빌드가 크기 경고를 낸다. 로그인만 첫 화면이라 그대로 둔다.
  const statics = [...readFileSync(appSource, 'utf8').matchAll(/^import .* from '\.\/pages\/(\w+)\.tsx'/gm)].map((m) => m[1])
  expect(statics).toEqual(['Login'])
})

test('a lazy page renders inside the shell', async () => {
  fakeApi({ 'GET /session': { authenticated: true }, 'GET /tokens': [], 'GET /projects': [] })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/tokens'] })} />
    </QueryClientProvider>,
  )
  expect(await screen.findByRole('heading', { level: 1, name: '토큰' })).toBeTruthy()
  expect(screen.getByRole('button', { name: '로그아웃' })).toBeTruthy()
})

test('logout goes to the login page even when the request fails', async () => {
  // 실패가 처리되지 않은 거부로 새면 vitest 가 실행을 실패로 끝낸다.
  fakeApi({
    'GET /session': { authenticated: true },
    'GET /tokens': [],
    'GET /projects': [],
    'DELETE /session': () => Promise.reject(new TypeError('offline')),
  })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter(routes, { initialEntries: ['/tokens'] })
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  fireEvent.click(await screen.findByRole('button', { name: '로그아웃' }))
  await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
})

test('the narrow-screen menu opens in a drawer and closes when a page is picked', async () => {
  fakeApi({ 'GET /session': { authenticated: true }, 'GET /tokens': [], 'GET /projects': [], 'GET /presets': [] })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter(routes, { initialEntries: ['/tokens'] })
  const user = userEvent.setup()
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  await user.click(await screen.findByRole('button', { name: '메뉴 열기' }))
  let drawer = await screen.findByRole('dialog', { name: '주 메뉴' })
  await user.click(within(drawer).getByRole('link', { name: '프리셋' }))
  await waitFor(() => expect(router.state.location.pathname).toBe('/presets'))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

  // 지금 화면을 다시 눌러도 닫힌다.
  await user.click(screen.getByRole('button', { name: '메뉴 열기' }))
  drawer = await screen.findByRole('dialog', { name: '주 메뉴' })
  await user.click(within(drawer).getByRole('link', { name: '프리셋' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})

function renderApp(path: string[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter(routes, { initialEntries: path })
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return router
}

test('going back closes the narrow-screen menu', async () => {
  fakeApi({ 'GET /session': { authenticated: true }, 'GET /tokens': [], 'GET /projects': [], 'GET /presets': [] })
  const user = userEvent.setup()
  const router = renderApp(['/presets', '/tokens'])
  await user.click(await screen.findByRole('button', { name: '메뉴 열기' }))
  await screen.findByRole('dialog', { name: '주 메뉴' })
  await act(() => router.navigate(-1))
  expect(router.state.location.pathname).toBe('/presets')
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})

test('focus goes to the page title when the revoked token takes its button away', async () => {
  const token = { id: 't1', name: 'ci', scope: 'read', project: null, createdAt: '2026-12-01T00:00:00Z', lastUsedAt: null }
  let tokens = [token]
  fakeApi({
    'GET /session': { authenticated: true },
    'GET /projects': [],
    'GET /tokens': () => json(tokens),
    'DELETE /tokens/t1': () => {
      tokens = []
      return new Response(null, { status: 204 })
    },
  })
  const user = userEvent.setup()
  renderApp(['/tokens'])
  await user.click(await screen.findByRole('button', { name: '폐기' }))
  await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: '폐기' }))
  await waitFor(() => expect(screen.queryByRole('button', { name: '폐기' })).toBeNull())
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: '토큰' })))
})

test('retrying a failed load by keyboard keeps focus on the page', async () => {
  let fail = true
  fakeApi({
    'GET /session': { authenticated: true },
    'GET /projects': [],
    'GET /tokens': () => (fail ? json({ error: { code: 'x', message: '못 읽음' } }, 500) : json([])),
  })
  const user = userEvent.setup()
  renderApp(['/tokens'])
  const retry = await screen.findByRole('button', { name: '다시 시도' })
  retry.focus()
  fail = false
  await user.keyboard('{Enter}')
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: '토큰' }))
})
