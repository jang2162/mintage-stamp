import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'

import { setLoginRedirect } from '../src/api.ts'
import { Login } from '../src/pages/Login.tsx'

let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  setLoginRedirect(() => {})
  sessionStorage.clear()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function renderLogin() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/" element={<p>프로젝트 화면</p>} />
          <Route path="/p/:p/sources" element={<p>원본 화면</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

test('login submits token and remember', async () => {
  fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }))
  sessionStorage.setItem('mintage.returnTo', '/p/demo/sources')
  const user = userEvent.setup()
  renderLogin()

  await user.type(screen.getByLabelText('관리 토큰'), 'ms_admin')
  await user.click(screen.getByRole('checkbox', { name: /30일/ }))
  await user.click(screen.getByRole('button', { name: '로그인' }))

  expect(await screen.findByText('원본 화면')).toBeTruthy()
  const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
  expect(url).toBe('/api/v1/session')
  expect(init.method).toBe('POST')
  expect(JSON.parse(init.body as string)).toEqual({ token: 'ms_admin', remember: true })
})

test('login goes to the project list without a remembered path', async () => {
  fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }))
  const user = userEvent.setup()
  renderLogin()
  await user.type(screen.getByLabelText('관리 토큰'), 'ms_admin')
  await user.click(screen.getByRole('button', { name: '로그인' }))
  expect(await screen.findByText('프로젝트 화면')).toBeTruthy()
  expect(JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string)).toEqual({ token: 'ms_admin', remember: false })
})

test('login shows the server error and stays', async () => {
  fetchMock.mockResolvedValueOnce(
    new Response(JSON.stringify({ error: { code: 'unauthorized', message: '관리 토큰이 아니다' } }), {
      status: 401,
      headers: { 'content-type': 'application/json' },
    }),
  )
  const user = userEvent.setup()
  renderLogin()
  await user.type(screen.getByLabelText('관리 토큰'), 'wrong')
  await user.click(screen.getByRole('button', { name: '로그인' }))
  expect((await screen.findByRole('alert')).textContent).toContain('관리 토큰이 아니다')
  expect(screen.queryByText('프로젝트 화면')).toBeNull()
})

test('login shows llms hint', () => {
  renderLogin()
  const link = screen.getByRole('link', { name: '/llms.txt' })
  expect(link.getAttribute('href')).toBe('/llms.txt')
  expect(link.closest('p')?.textContent).toContain('에이전트')
})

test('the admin token stays hidden while typing and there is no way to reveal it', async () => {
  const user = userEvent.setup()
  renderLogin()
  const input = screen.getByLabelText('관리 토큰') as HTMLInputElement
  await user.type(input, 'ms_admin')
  expect(input.type).toBe('password')
  expect(input.getAttribute('autocomplete')).toBe('current-password')
  // 로그인 단추 하나뿐이다. 값을 드러내는 단추가 없다.
  expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['로그인'])
})

test('a dropped connection is not blamed on the token', async () => {
  fetchMock.mockRejectedValueOnce(new TypeError('offline'))
  const user = userEvent.setup()
  renderLogin()
  await user.type(screen.getByLabelText('관리 토큰'), 'ms_admin')
  await user.click(screen.getByRole('button', { name: '로그인' }))
  expect((await screen.findByRole('alert')).textContent).toContain('서버에 연결하지 못했습니다')
  expect(screen.getByLabelText('관리 토큰').getAttribute('aria-invalid')).not.toBe('true')
})
