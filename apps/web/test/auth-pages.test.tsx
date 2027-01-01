import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'

import { routes } from '../src/app.tsx'
import { describedText, fakeApi, MINA, problem, SETUP_DONE, SIGNED_OUT } from './fake-api.tsx'

const KEY = '7KQ2M-9TX4C-HB6RN-3WYPD'
const setupNeeded = (previousToken = false, signInPolicies = ['password']) => ({
  ...SETUP_DONE,
  auth: { ...SETUP_DONE.auth, setup: { required: true, signInPolicies, previousToken } },
})
const ENTERED = { status: 'signed_in', user: MINA }
const HOME = { 'GET /projects': [] }

/** 링크를 연 것처럼 진짜 주소창에도 적는다. 키는 라우터가 아니라 주소창에서 읽는다. */
function open(path: string) {
  window.history.replaceState(null, '', path)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return router
}

const sent = (api: ReturnType<typeof fakeApi>, path: string) =>
  api.find('POST', path).map((c) => JSON.parse(c.init.body as string) as Record<string, unknown>)

beforeEach(() => sessionStorage.clear())
afterEach(() => {
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

describe('로그인', () => {
  test('signs in and returns to the page that was cut off', async () => {
    const api = fakeApi({ ...SIGNED_OUT, ...HOME, 'GET /presets': [], 'POST /api/auth/sign-in': ENTERED })
    const user = userEvent.setup()
    const router = open('/presets')
    await user.type(await screen.findByLabelText('사용자 이름 또는 이메일'), 'mina')
    await user.type(screen.getByLabelText('비밀번호'), 'correct horse battery staple')
    await user.click(screen.getByRole('button', { name: '로그인' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/presets'))
    expect(sent(api, '/api/auth/sign-in')).toEqual([{ login: 'mina', password: 'correct horse battery staple' }])
    expect(await screen.findByText('mina')).toBeTruthy()
  })

  test('says what went wrong and keeps what was typed', async () => {
    let answer = problem(401, { code: 'unauthenticated', reason: 'invalid_credentials' })
    fakeApi({ ...SIGNED_OUT, 'POST /api/auth/sign-in': () => answer })
    const user = userEvent.setup()
    const router = open('/login')
    await user.type(await screen.findByLabelText('사용자 이름 또는 이메일'), 'mina')
    await user.type(screen.getByLabelText('비밀번호'), 'wrong')
    await user.click(screen.getByRole('button', { name: '로그인' }))
    expect((await screen.findByRole('alert')).textContent).toBe('사용자 이름이나 비밀번호가 올바르지 않습니다.')
    expect((screen.getByLabelText('사용자 이름 또는 이메일') as HTMLInputElement).value).toBe('mina')

    answer = problem(429, { code: 'rate_limited', reason: 'too_many_attempts' }, { 'retry-after': '840' })
    await user.click(screen.getByRole('button', { name: '로그인' }))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('14분 뒤에'))
    expect(router.state.location.pathname).toBe('/login')
  })

  test('a dropped connection is not blamed on the password', async () => {
    fakeApi({ ...SIGNED_OUT, 'POST /api/auth/sign-in': () => Promise.reject(new TypeError('offline')) })
    const user = userEvent.setup()
    open('/login')
    await user.type(await screen.findByLabelText('비밀번호'), 'x')
    await user.click(screen.getByRole('button', { name: '로그인' }))
    expect((await screen.findByRole('alert')).textContent).toContain('서버에 연결하지 못했습니다')
  })

  test('keeps the guide for agents, and tells password managers what is what', async () => {
    fakeApi(SIGNED_OUT)
    open('/login')
    const password = (await screen.findByLabelText('비밀번호')) as HTMLInputElement
    expect([password.type, password.autocomplete]).toEqual(['password', 'current-password'])
    expect((screen.getByLabelText('사용자 이름 또는 이메일') as HTMLInputElement).autocomplete).toBe('username')
    expect(screen.getByRole('link', { name: '/llms.txt' }).closest('p')?.textContent).toContain('에이전트')
  })

  test('draws no password field until it knows the address is safe', async () => {
    let answer!: (r: Response) => void
    fakeApi({ ...SIGNED_OUT, 'GET /api/config': () => new Promise<Response>((resolve) => (answer = resolve)) })
    open('/login')
    expect(await screen.findByRole('heading', { level: 1, name: '로그인' })).toBeTruthy()
    await waitFor(() => expect(answer).toBeDefined())
    expect(document.querySelector('input')).toBeNull()
    // 공개 주소가 https 인데 http(시험의 localhost)로 열렸다. 옮겨 가는 동안에도 그리지 않는다.
    answer(new Response(JSON.stringify({ ...SETUP_DONE, publicUrl: 'https://stamp.example.com' })))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(document.querySelector('input')).toBeNull()
  })
})

describe('첫 설정', () => {
  test('a visitor of a new server is led to the setup and asked for the key', async () => {
    const api = fakeApi({
      ...SIGNED_OUT,
      'GET /api/config': setupNeeded(),
      'POST /api/auth/setup/check': () => problem(401, { code: 'unauthenticated', reason: 'setup_key_invalid' }),
    })
    const user = userEvent.setup()
    const router = open('/')
    const key = (await screen.findByLabelText('설정 키')) as HTMLInputElement
    expect(router.state.location.pathname).toBe('/setup')
    expect((screen.getByRole('textbox', { name: '서버 로그를 보는 명령' }) as HTMLInputElement).value).toBe('docker compose logs mintage')
    await user.click(screen.getByRole('button', { name: '다음' }))
    expect(screen.getByRole('alert').textContent).toBe('설정 키를 입력하세요.')
    expect(sent(api, '/api/auth/setup/check')).toEqual([])
    await user.type(key, 'wrong')
    await user.click(screen.getByRole('button', { name: '다음' }))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('설정 키가 올바르지 않습니다'))
    expect(key.value).toBe('wrong')
    expect(key.getAttribute('aria-invalid')).toBe('true')
  })

  test('the link opens the form, and finishing it enters the app', async () => {
    const api = fakeApi({
      ...SIGNED_OUT,
      ...HOME,
      'GET /api/config': setupNeeded(),
      'POST /api/auth/setup/check': { expiresAt: '2027-01-02T00:00:00Z' },
      'POST /api/auth/setup': ENTERED,
    })
    const user = userEvent.setup()
    const router = open(`/setup#${KEY}`)
    await user.type(await screen.findByLabelText('조직 이름'), '우리 팀')
    expect(window.location.hash).toBe('')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('초기 설정')
    // 고를 것이 하나뿐이면 로그인 방식을 묻지 않는다.
    expect(screen.queryByRole('radio')).toBeNull()
    await user.type(screen.getByLabelText('사용자 이름'), 'mina')
    await user.type(screen.getByLabelText('비밀번호'), 'correct horse battery staple')
    await user.click(screen.getByRole('button', { name: '설정 완료' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
    expect(sent(api, '/api/auth/setup')).toEqual([
      { key: KEY, organizationName: '우리 팀', signInPolicy: 'password', username: 'mina', password: 'correct horse battery staple' },
    ])
  })

  test('offers the second factor as soon as the server does', async () => {
    const api = fakeApi({
      ...SIGNED_OUT,
      ...HOME,
      'GET /api/config': setupNeeded(false, ['password', 'password_and_second_factor']),
      'POST /api/auth/setup/check': {},
      'POST /api/auth/setup': ENTERED,
    })
    const user = userEvent.setup()
    open(`/setup#${KEY}`)
    await user.click(await screen.findByRole('radio', { name: /비밀번호와 2단계 인증/ }))
    await user.click(screen.getByRole('button', { name: '설정 완료' }))
    await waitFor(() => expect(sent(api, '/api/auth/setup')[0]).toMatchObject({ signInPolicy: 'password_and_second_factor' }))
  })

  test('puts each mistake at its field', async () => {
    fakeApi({
      ...SIGNED_OUT,
      'GET /api/config': setupNeeded(),
      'POST /api/auth/setup/check': {},
      'POST /api/auth/setup': () =>
        problem(400, {
          code: 'validation_failed',
          errors: [
            { path: 'organizationName', code: 'required', message: 'Required.', userMessage: '조직 이름을 입력하세요.' },
            { path: 'password', code: 'too_short', message: 'Short.', userMessage: '비밀번호는 12자 이상이어야 합니다.' },
          ],
        }),
    })
    const user = userEvent.setup()
    open(`/setup#${KEY}`)
    await user.click(await screen.findByRole('button', { name: '설정 완료' }))
    await waitFor(() => expect(describedText(screen.getByLabelText('조직 이름'))).toContain('조직 이름을 입력하세요.'))
    expect(describedText(screen.getByLabelText('비밀번호'))).toContain('비밀번호는 12자 이상이어야 합니다.')
    expect(screen.getByLabelText('사용자 이름').getAttribute('aria-invalid')).not.toBe('true')
    expect(screen.getAllByRole('alert')).toHaveLength(2)
  })

  test('an expired link shows the command for a new one', async () => {
    fakeApi({
      ...SIGNED_OUT,
      'GET /api/config': setupNeeded(),
      'POST /api/auth/setup/check': () => problem(401, { code: 'unauthenticated', reason: 'setup_key_expired' }),
    })
    open(`/setup#${KEY}`)
    expect(await screen.findByText('설정 키가 만료되었습니다')).toBeTruthy()
    const command = screen.getByRole('textbox', { name: '새 설정 키를 발급하는 명령' }) as HTMLInputElement
    expect(command.value).toBe('docker compose exec mintage mintage-server setup key')
  })

  test('a finished server sends the setup page away', async () => {
    fakeApi(SIGNED_OUT)
    const router = open(`/setup#${KEY}`)
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
  })

  test('somebody who finished later is sent to the sign-in', async () => {
    let config: object = setupNeeded()
    fakeApi({
      ...SIGNED_OUT,
      'GET /api/config': () => new Response(JSON.stringify(config)),
      'POST /api/auth/setup/check': {},
      'POST /api/auth/setup': () => problem(409, { code: 'conflict', reason: 'setup_completed' }),
    })
    const user = userEvent.setup()
    const router = open(`/setup#${KEY}`)
    const submit = await screen.findByRole('button', { name: '설정 완료' })
    config = SETUP_DONE
    await user.click(submit)
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
  })
})

describe('관리자 토큰을 쓰던 서버', () => {
  test('makes the account with the admin token in one form', async () => {
    const TOKEN = 'old-admin-token-0123456789abcdef'
    let answer = problem(401, { code: 'unauthenticated', reason: 'setup_key_invalid' })
    const api = fakeApi({ ...SIGNED_OUT, ...HOME, 'GET /api/config': setupNeeded(true), 'POST /api/auth/setup': () => answer })
    const user = userEvent.setup()
    const router = open('/')
    const proof = (await screen.findByLabelText('현재 관리자 토큰')) as HTMLInputElement
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('로그인 계정 만들기')
    expect(screen.getByText(/발급한 토큰은 변경되지 않습니다/)).toBeTruthy()

    await user.click(screen.getByRole('button', { name: '계정 만들기' }))
    expect(screen.getByRole('alert').textContent).toBe('현재 관리자 토큰이나 설정 키를 입력하세요.')
    expect(sent(api, '/api/auth/setup')).toEqual([])

    await user.type(proof, TOKEN)
    await user.type(screen.getByLabelText('조직 이름'), '우리 팀')
    await user.type(screen.getByLabelText('사용자 이름'), 'mina')
    await user.type(screen.getByLabelText('비밀번호'), 'correct horse battery staple')
    await user.click(screen.getByRole('button', { name: '계정 만들기' }))
    await waitFor(() => expect(describedText(proof)).toContain('관리자 토큰이 올바르지 않습니다'))
    expect((screen.getByLabelText('사용자 이름') as HTMLInputElement).value).toBe('mina')

    answer = new Response(JSON.stringify(ENTERED))
    await user.click(screen.getByRole('button', { name: '계정 만들기' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
    expect(sent(api, '/api/auth/setup')[1]).toMatchObject({ previousToken: TOKEN, username: 'mina' })
  })

  test('does not ask for the token when the link from the log proved it', async () => {
    fakeApi({ ...SIGNED_OUT, 'GET /api/config': setupNeeded(true), 'POST /api/auth/setup/check': {} })
    open(`/setup#${KEY}`)
    expect(await screen.findByLabelText('조직 이름')).toBeTruthy()
    expect(screen.queryByLabelText('현재 관리자 토큰')).toBeNull()
  })
})

describe('계정 복구', () => {
  test('sets a new password from the link and leads to the sign-in with the name filled in', async () => {
    const api = fakeApi({
      ...SIGNED_OUT,
      'POST /api/auth/recover/check': { username: 'mina', expiresAt: '2027-01-02T00:00:00Z' },
      'POST /api/auth/recover': () => new Response(null, { status: 204 }),
    })
    const user = userEvent.setup()
    const router = open(`/recover#${KEY}`)
    expect(((await screen.findByLabelText('사용자 이름')) as HTMLInputElement).value).toBe('mina')
    expect(window.location.hash).toBe('')
    await user.type(screen.getByLabelText('새 비밀번호'), 'a good new password')
    await user.click(screen.getByRole('button', { name: '비밀번호 변경' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
    expect(sent(api, '/api/auth/recover')).toEqual([{ key: KEY, password: 'a good new password' }])
    expect(await screen.findByText('비밀번호를 변경했습니다. 새 비밀번호로 로그인하세요.')).toBeTruthy()
    expect((screen.getByLabelText('사용자 이름 또는 이메일') as HTMLInputElement).value).toBe('mina')
  })

  test('a used link says so and shows the command for a new one', async () => {
    fakeApi({
      ...SIGNED_OUT,
      'POST /api/auth/recover/check': () => problem(401, { code: 'unauthenticated', reason: 'recovery_key_invalid' }),
    })
    open(`/recover#${KEY}`)
    expect((await screen.findByRole('alert')).textContent).toContain('복구 링크는 한 번만 사용할 수 있습니다')
    const command = screen.getByRole('textbox', { name: '서버에서 새 링크를 발급하는 명령' }) as HTMLInputElement
    expect(command.value).toBe('docker compose exec mintage mintage-server admin reset-link')
  })
})

describe('비밀번호 변경', () => {
  const openDialog = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(await screen.findByRole('button', { name: '비밀번호 변경' }))
    return screen.findByRole('dialog', { name: '비밀번호 변경' })
  }

  test('changes it and says what happens to the other browsers', async () => {
    const api = fakeApi({ ...HOME, 'POST /api/auth/change-password': () => new Response(null, { status: 204 }) })
    const user = userEvent.setup()
    open('/')
    const dialog = await openDialog(user)
    await user.type(within(dialog).getByLabelText('현재 비밀번호'), 'old password here')
    await user.type(within(dialog).getByLabelText('새 비밀번호'), 'a good new password')
    await user.click(within(dialog).getByRole('button', { name: '변경' }))
    expect(await screen.findByText(/비밀번호를 변경했습니다. 다른 브라우저에서는 로그아웃됩니다/)).toBeTruthy()
    expect(sent(api, '/api/auth/change-password')).toEqual([{ currentPassword: 'old password here', newPassword: 'a good new password' }])
    await user.click(screen.getByRole('button', { name: '확인' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  test('puts a wrong current password at its field, and leaves when the session ended', async () => {
    let answer = problem(401, { code: 'unauthenticated', reason: 'invalid_credentials' })
    const api = fakeApi({ ...HOME, 'POST /api/auth/change-password': () => answer })
    const user = userEvent.setup()
    const router = open('/')
    const dialog = await openDialog(user)
    await user.click(within(dialog).getByRole('button', { name: '변경' }))
    await waitFor(() =>
      expect(describedText(within(dialog).getByLabelText('현재 비밀번호'))).toContain('현재 비밀번호가 올바르지 않습니다.'),
    )
    answer = problem(401, { code: 'unauthenticated' })
    api.set(SIGNED_OUT)
    await user.click(within(dialog).getByRole('button', { name: '변경' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
  })
})
