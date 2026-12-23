import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { lazy } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router'

import { PageBoundary } from '../src/layout/PageBoundary.tsx'
import { Shell } from '../src/layout/Shell.tsx'
import { UiRoot } from '../src/layout/UiRoot.tsx'
import { fakeApi } from './fake-api.tsx'

afterEach(() => vi.restoreAllMocks())
afterEach(() => vi.unstubAllGlobals())

// 재배포 뒤 옛 청크가 사라졌을 때 브라우저가 내는 오류와 같은 모양.
const chunkError = () => new TypeError('Failed to fetch dynamically imported module: http://localhost/assets/Gone-x.js')
const Gone = lazy(() => Promise.reject(chunkError()))

function Boom(): never {
  throw new Error('렌더 중 오류')
}

function renderShell(path: string) {
  fakeApi({ 'GET /session': { authenticated: true } })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route
            element={
              <UiRoot>
                <Shell />
              </UiRoot>
            }
          >
            <Route path="gone" element={<Gone />} />
            <Route path="ok" element={<h1>멀쩡한 화면</h1>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

test('a page chunk that fails to load shows a message and keeps the nav', async () => {
  renderShell('/gone')
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', expect.stringContaining('화면을 불러오지 못했어요'))
  expect(screen.getByRole('button', { name: '다시 불러오기' })).toBeTruthy()
  expect(screen.getByRole('button', { name: '로그아웃' })).toBeTruthy()

  // 다른 화면으로 옮기면 오류 화면이 걷힌다.
  await userEvent.setup().click(screen.getByRole('link', { name: '프리셋' }))
  expect(screen.queryByRole('alert')).toBeNull()
})

test('chunk failure reloads the page, other errors retry in place', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const user = userEvent.setup()
  const reload = vi.fn()
  const { unmount } = render(
    <PageBoundary onReload={reload}>
      <Gone />
    </PageBoundary>,
  )
  await user.click(await screen.findByRole('button', { name: '다시 불러오기' }))
  expect(reload).toHaveBeenCalledOnce()
  unmount()

  const other = vi.fn()
  render(
    <PageBoundary onReload={other}>
      <Boom />
    </PageBoundary>,
  )
  await user.click(await screen.findByRole('button', { name: '다시 불러오기' }))
  expect(other).not.toHaveBeenCalled()
  expect(screen.getByRole('alert')).toBeTruthy()
})
