import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createMemoryRouter, RouterProvider } from 'react-router'

import { routes } from '../src/app.tsx'
import { fakeApi } from './fake-api.tsx'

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
