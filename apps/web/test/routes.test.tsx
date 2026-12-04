import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createMemoryRouter, RouterProvider } from 'react-router'

import { routes } from '../src/app.tsx'
import { fakeApi } from './fake-api.tsx'

afterEach(() => vi.unstubAllGlobals())

const appSource = resolve(dirname(fileURLToPath(import.meta.url)), '../src/app.tsx')

test('pages behind the shell are split into lazy chunks', () => {
  // 정적으로 가져오면 모든 화면이 첫 청크에 들어가 빌드가 크기 경고를 낸다(R68). 로그인만 첫 화면이라 그대로 둔다.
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
