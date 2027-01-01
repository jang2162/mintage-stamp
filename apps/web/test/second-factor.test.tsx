import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'

import { routes } from '../src/app.tsx'
import { describedText, fakeApi, isOff, MINA, problem, SETUP_DONE, SIGNED_OUT } from './fake-api.tsx'

const ENTERED = { status: 'signed_in', user: MINA }
/** 로그인한 뒤의 서버. 바꾸지 않으면 앱이 세션을 다시 확인하고 로그인 화면으로 돌려보낸다. */
const SIGNED_IN = { 'GET /api/auth/session': { user: MINA, expiresAt: '2030-01-01T00:00:00Z' } }
const HOME = { 'GET /projects': [] }
const CODES = ['7KQ2M-9TX4C-HB6RN', '3WYPD-J81VE-5QGZA']
const SETUP = {
  secret: 'JBSWY3DPEHPK3PXP',
  uri: 'otpauth://totp/x?secret=JBSWY3DPEHPK3PXP',
  state: 's1',
  expiresAt: '2027-01-01T00:30:00Z',
}
const OPTIONS = { options: { challenge: 'AAAA', user: { id: 'dTE', name: 'mina', displayName: 'mina' } }, state: 'p1' }
const config = (auth: object) => ({ ...SETUP_DONE, auth: { ...SETUP_DONE.auth, secondFactors: ['totp', 'passkey'], ...auth } })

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
  api.find('POST', path).map((c) => (c.init.body === undefined ? null : (JSON.parse(c.init.body as string) as Record<string, unknown>)))

/** 이 브라우저에서 패스키를 쓸 수 있게 한다. 만든 것과 서명은 서버의 시험이 본다. */
function withPasskeys() {
  const bytes = new Uint8Array([1, 2, 3]).buffer
  const made = {
    id: 'AQID',
    rawId: bytes,
    type: 'public-key',
    getClientExtensionResults: () => ({}),
    response: { clientDataJSON: bytes, attestationObject: bytes, authenticatorData: bytes, signature: bytes, userHandle: null },
  }
  const credentials = { create: vi.fn(async () => made), get: vi.fn(async () => made) }
  vi.stubGlobal('PublicKeyCredential', function PublicKeyCredential() {})
  Object.defineProperty(navigator, 'credentials', { value: credentials, configurable: true })
  return credentials
}

const typeCode = async (user: ReturnType<typeof userEvent.setup>, code: string) => {
  await user.click(screen.getByLabelText('1번째 자리'))
  await user.keyboard(code)
}
const press = (user: ReturnType<typeof userEvent.setup>, name: string) => user.click(screen.getByRole('button', { name }))
const title = (name: string) => screen.findByRole('heading', { level: 1, name })

async function signInWithPassword(answer: object, more: Record<string, unknown> = {}) {
  const api = fakeApi({ ...SIGNED_OUT, ...HOME, 'GET /api/config': config({}), 'POST /api/auth/sign-in': answer, ...more })
  const user = userEvent.setup()
  const router = open('/login')
  await user.type(await screen.findByLabelText('사용자 이름 또는 이메일'), 'mina')
  await user.type(screen.getByLabelText('비밀번호'), 'correct horse battery staple')
  await press(user, '로그인')
  return { api, user, router }
}

beforeEach(() => sessionStorage.clear())
afterEach(() => {
  vi.unstubAllGlobals()
  Reflect.deleteProperty(navigator, 'credentials')
  window.history.replaceState(null, '', '/')
})

describe('로그인의 둘째 단계', () => {
  const needed = (...methods: string[]) => ({ status: 'second_factor_required', methods })

  test('asks for the code and enters with the right one', async () => {
    const answers = [problem(401, { code: 'unauthenticated', reason: 'second_factor_invalid' }), new Response(JSON.stringify(ENTERED))]
    const { api, user, router } = await signInWithPassword(needed('totp', 'recovery_code'), {
      'POST /api/auth/sign-in/second-factor': () => answers.shift()!,
    })
    await title('2단계 인증')
    expect(router.state.location.pathname).toBe('/login')
    await press(user, '로그인')
    expect(screen.getByRole('alert').textContent).toBe('6자리 코드를 입력하세요.')
    expect(sent(api, '/api/auth/sign-in/second-factor')).toEqual([])
    await typeCode(user, '000000')
    await press(user, '로그인')
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('코드가 올바르지 않거나'))
    // 이 브라우저에는 패스키가 없고, 서버도 켜져 있다고 하지 않았다.
    expect(screen.queryByRole('button', { name: '패스키로 로그인' })).toBeNull()
    await typeCode(user, '123456')
    await press(user, '로그인')
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
    expect(sent(api, '/api/auth/sign-in/second-factor')).toEqual([{ code: '000000' }, { code: '123456' }])
  })

  test('takes a recovery code when the phone is gone, and comes back to the code', async () => {
    const { api, user, router } = await signInWithPassword(needed('totp', 'recovery_code'), {
      'POST /api/auth/sign-in/second-factor': { ...ENTERED, recoveryCodesLeft: 3 },
    })
    await title('2단계 인증')
    await press(user, '복구 코드로 로그인')
    const field = screen.getByLabelText('복구 코드')
    expect(describedText(field)).toContain('관리자에게 복구 링크를')
    await press(user, '인증 앱의 코드로 로그인')
    expect(screen.getByLabelText('1번째 자리')).toBeTruthy()
    await press(user, '복구 코드로 로그인')
    await user.type(screen.getByLabelText('복구 코드'), CODES[0]!)
    await press(user, '로그인')
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
    expect(sent(api, '/api/auth/sign-in/second-factor')).toEqual([{ recoveryCode: CODES[0] }])
  })

  test('offers only the passkey to somebody who has only that', async () => {
    const credentials = withPasskeys()
    const { user, router } = await signInWithPassword(needed('recovery_code', 'passkey'), {
      'POST /api/auth/passkeys/sign-in/options': OPTIONS,
      'POST /api/auth/passkeys/sign-in': ENTERED,
    })
    await title('2단계 인증')
    expect(screen.queryByLabelText('1번째 자리')).toBeNull()
    await press(user, '패스키로 로그인')
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
    expect(credentials.get).toHaveBeenCalledOnce()
  })

  test('says what to do when nothing is left', async () => {
    const { user } = await signInWithPassword(needed())
    await title('2단계 인증')
    expect(screen.getByText(/사용할 수 있는 인증 방법이 없습니다/)).toBeTruthy()
    await press(user, '다른 계정으로 로그인')
    await title('로그인')
    expect((screen.getByLabelText('비밀번호') as HTMLInputElement).value).toBe('')
    expect((screen.getByLabelText('사용자 이름 또는 이메일') as HTMLInputElement).value).toBe('mina')
  })

  test('shows new recovery codes to somebody who has none left, before it lets them go', async () => {
    withPasskeys()
    const api = fakeApi({
      ...SIGNED_OUT,
      ...HOME,
      'GET /api/config': config({ methods: ['password', 'passkey'] }),
      'POST /api/auth/passkeys/sign-in/options': OPTIONS,
      'POST /api/auth/passkeys/sign-in': { ...ENTERED, recoveryCodesLeft: 0 },
      'POST /api/auth/recovery-codes': { recoveryCodes: CODES },
    })
    const user = userEvent.setup()
    const router = open('/login')
    await user.click(await screen.findByRole('button', { name: '패스키로 로그인' }))
    await title('복구 코드')
    for (const code of CODES) expect(screen.getByText(code)).toBeTruthy()
    expect(router.state.location.pathname).toBe('/login')
    api.set(SIGNED_IN)
    await press(user, '완료')
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
  })

  test('the sign-in page has a passkey button only where one can work', async () => {
    fakeApi({ ...SIGNED_OUT, 'GET /api/config': config({ methods: ['password', 'passkey'] }) })
    open('/login')
    await screen.findByLabelText('비밀번호')
    expect(screen.queryByRole('button', { name: '패스키로 로그인' })).toBeNull()
  })
})

describe('등록해야 로그인되는 서버', () => {
  test('leads from the password to the app and the recovery codes', async () => {
    const { api, user, router } = await signInWithPassword(
      { status: 'second_factor_setup_required', methods: ['totp', 'passkey'] },
      { 'POST /api/auth/totp/setup': SETUP, 'POST /api/auth/totp': { ...ENTERED, recoveryCodes: CODES } },
    )
    await title('2단계 인증 등록')
    // 이 브라우저에서 쓸 수 없는 패스키는 권하지 않는다.
    expect(within(screen.getByRole('list', { name: '2단계 인증 등록' })).getAllByRole('button')).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: /인증 앱/ }))
    await title('인증 앱 등록')
    expect(screen.getByRole('img', { name: '인증 앱에 등록하는 QR 코드' })).toBeTruthy()
    expect((screen.getByLabelText('직접 입력할 키') as HTMLInputElement).value).toBe('JBSW Y3DP EHPK 3PXP')
    await typeCode(user, '123456')
    await press(user, '등록')
    await title('복구 코드')
    expect(sent(api, '/api/auth/totp')).toEqual([{ state: 's1', code: '123456' }])
    expect(router.state.location.pathname).toBe('/login')
    api.set(SIGNED_IN)
    await press(user, '완료')
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
  })

  test('goes back to the password when the time is over', async () => {
    const { user } = await signInWithPassword(
      { status: 'second_factor_setup_required', methods: ['totp'] },
      { 'POST /api/auth/totp/setup': () => problem(401, { code: 'unauthenticated' }) },
    )
    await title('2단계 인증 등록')
    await user.click(screen.getByRole('button', { name: /인증 앱/ }))
    await title('로그인')
    expect(screen.getByRole('alert').textContent).toContain('다시 로그인하세요')
  })
})

describe('첫 설정', () => {
  const KEY = '7KQ2M-9TX4C-HB6RN-3WYPD'
  const setup = { required: true, signInPolicies: ['password', 'password_and_second_factor'], previousToken: false }
  async function fill(answer: object, more: Record<string, unknown> = {}) {
    const api = fakeApi({
      ...SIGNED_OUT,
      ...HOME,
      'GET /api/config': config({ setup }),
      'POST /api/auth/setup/check': { expiresAt: '2027-01-02T00:00:00Z' },
      'POST /api/auth/setup': answer,
      ...more,
    })
    const user = userEvent.setup()
    const router = open(`/setup#${KEY}`)
    await user.type(await screen.findByLabelText('조직 이름'), '우리 팀')
    await user.type(screen.getByLabelText('사용자 이름'), 'mina')
    // 로그인 방식에도 「비밀번호」 가 있다.
    await user.type(screen.getByLabelText('비밀번호', { selector: 'input[type="password"]' }), 'correct horse battery staple')
    return { api, user, router }
  }

  test('asks for the second factor at once when that is what was chosen', async () => {
    const { api, user, router } = await fill({ status: 'second_factor_setup_required', methods: ['totp', 'passkey'] })
    expect((screen.getByRole('radio', { name: '비밀번호' }) as HTMLInputElement).checked).toBe(true)
    await user.click(screen.getByRole('radio', { name: /2단계 인증/ }))
    await press(user, '설정 완료')
    await title('2단계 인증 등록')
    expect(sent(api, '/api/auth/setup')[0]).toMatchObject({ signInPolicy: 'password_and_second_factor' })
    expect(router.state.location.pathname).toBe('/setup')
    // 첫 계정이라 다른 계정이 없다.
    expect(screen.queryByRole('button', { name: '다른 계정으로 로그인' })).toBeNull()
  })

  test('offers a passkey once after a password-only setup, and it can be skipped', async () => {
    const credentials = withPasskeys()
    const { api, user, router } = await fill(ENTERED)
    api.set(SIGNED_IN)
    await press(user, '설정 완료')
    await title('패스키 등록')
    await press(user, '나중에')
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
    expect(credentials.create).not.toHaveBeenCalled()
  })

  test('adds the passkey and enters, or says why not', async () => {
    const credentials = withPasskeys()
    credentials.create.mockRejectedValueOnce(new DOMException('no', 'NotAllowedError'))
    const { api, user, router } = await fill(ENTERED, {
      'POST /api/auth/passkeys/options': OPTIONS,
      'POST /api/auth/passkeys': { ...ENTERED, recoveryCodes: null },
    })
    api.set(SIGNED_IN)
    await press(user, '설정 완료')
    await title('패스키 등록')
    await press(user, '패스키 등록')
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('패스키 확인을 마치지 못했습니다'))
    await press(user, '패스키 등록')
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
  })
})

test('the recovery link warns that it drops the second factor', async () => {
  fakeApi({ ...SIGNED_OUT, 'POST /api/auth/recover/check': { username: 'mina', resetsSecondFactor: true } })
  open('/recover#7KQ2M-9TX4C-HB6RN-3WYPD')
  expect(await screen.findByText(/인증 앱, 복구 코드, 패스키가 모두 삭제됩니다/)).toBeTruthy()
})

describe('계정 보안', () => {
  const MAC = { id: 'k1', name: 'Mac', createdAt: '2027-01-01T00:00:00Z', lastUsedAt: null }
  const PHONE = { id: 'k2', name: 'iPhone', createdAt: '2026-12-20T00:00:00Z', lastUsedAt: '2026-12-21T03:00:00Z' }
  const overview = (more: object = {}) => ({
    required: false,
    enabled: true,
    confirmed: true,
    addable: ['totp', 'passkey'],
    totp: { createdAt: '2027-01-01T00:00:00Z' },
    recoveryCodesLeft: 8,
    passkeys: [MAC, PHONE],
    ...more,
  })
  const done = () => new Response(null, { status: 204 })
  const later = () => problem(403, { code: 'permission_denied', reason: 'confirmation_required' })

  async function show(state: object, more: Record<string, unknown> = {}) {
    const api = fakeApi({ 'GET /api/auth/security': state, ...more })
    const user = userEvent.setup()
    const router = open('/security')
    await screen.findByRole('region', { name: '2단계 인증' })
    return { api, user, router }
  }
  const dialog = (name: string) => screen.findByRole('dialog', { name })

  test('shows what protects the account', async () => {
    withPasskeys()
    await show(overview())
    const factor = screen.getByRole('region', { name: '2단계 인증' })
    expect(within(factor).getByText('2027-01-01 등록')).toBeTruthy()
    expect(within(factor).getByText('8개 남음')).toBeTruthy()
    const passkeys = screen.getByRole('region', { name: '패스키' })
    expect(within(passkeys).getByText('마지막 사용: 2026-12-21')).toBeTruthy()
    expect(within(passkeys).getByRole('button', { name: 'iPhone 패스키 삭제' })).toBeTruthy()
    expect(within(passkeys).getByRole('button', { name: '패스키 추가' })).toBeTruthy()
  })

  test('has no recovery codes to speak of on an account that only uses the password', async () => {
    await show(overview({ enabled: false, totp: null, recoveryCodesLeft: 0, passkeys: [] }))
    expect(screen.queryByText('복구 코드')).toBeNull()
    expect(screen.getByRole('button', { name: '등록' })).toBeTruthy()
  })

  test.each([
    ['another way is left', {}, '남은 수단으로 계속됩니다'],
    ['it was the last', { passkeys: [] }, '이제 비밀번호만으로 로그인할 수 있습니다'],
  ])('asks before it turns the app off, and says what follows when %s', async (_name, state, words) => {
    const { api, user } = await show(overview(state), { 'POST /api/auth/totp/remove': done })
    await press(user, '끄기')
    const question = await screen.findByRole('alertdialog', { name: '인증 앱을 끌까요?' })
    expect(question.textContent).toContain(words)
    expect(sent(api, '/api/auth/totp/remove')).toEqual([])
    await user.click(within(question).getByRole('button', { name: '끄기' }))
    await waitFor(() => expect(api.find('GET', '/api/auth/security')).toHaveLength(2))
    expect(sent(api, '/api/auth/totp/remove')).toEqual([null])
  })

  test('cannot remove the last one where it is required, and says so', async () => {
    await show(overview({ required: true, passkeys: [] }))
    expect(screen.queryByRole('button', { name: '끄기' })).toBeNull()
    expect(screen.getByText(/2단계 인증이 필수입니다/)).toBeTruthy()
    expect(screen.getByRole('button', { name: '변경' })).toBeTruthy()
  })

  test('asks who it is when the sign-in is old, then finishes what was started', async () => {
    let confirmed = false
    const answers = [problem(401, { code: 'unauthenticated', reason: 'second_factor_invalid' }), done()]
    const { api, user } = await show(overview(), {
      'POST /api/auth/passkeys/remove': () => (confirmed ? done() : later()),
      'POST /api/auth/confirm': () => {
        const answer = answers.shift()!
        confirmed = answer.status === 204
        return answer
      },
    })
    await press(user, 'iPhone 패스키 삭제')
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: '삭제' }))
    const box = await dialog('본인 확인')
    await user.type(within(box).getByLabelText('비밀번호'), 'correct horse battery staple')
    await typeCode(user, '000000')
    await user.click(within(box).getByRole('button', { name: '확인' }))
    await waitFor(() => expect(within(box).getByRole('alert').textContent).toContain('코드가 올바르지 않거나'))
    await typeCode(user, '123456')
    await user.click(within(box).getByRole('button', { name: '확인' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(sent(api, '/api/auth/confirm').at(-1)).toEqual({ password: 'correct horse battery staple', code: '123456' })
    expect(sent(api, '/api/auth/passkeys/remove')).toEqual([{ id: 'k2' }, { id: 'k2' }])
    await waitFor(() => expect(api.find('GET', '/api/auth/security')).toHaveLength(2))
  })

  test('takes a recovery code from somebody who lost the phone, and lets them change their mind without an error', async () => {
    const { api, user } = await show(overview({ passkeys: [] }), {
      'POST /api/auth/totp/remove': later,
      'POST /api/auth/confirm': done,
    })
    await press(user, '끄기')
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: '끄기' }))
    await dialog('본인 확인')
    await press(user, '취소')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.queryByRole('alert')).toBeNull()

    await press(user, '끄기')
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: '끄기' }))
    const box = await dialog('본인 확인')
    // 비밀번호부터 채우고, 방법을 바꾸면 새로 나온 칸으로 간다. 누른 단추는 사라진다.
    await waitFor(() => expect(document.activeElement).toBe(within(box).getByLabelText('비밀번호')))
    await press(user, '복구 코드 사용')
    await waitFor(() => expect(document.activeElement).toBe(within(box).getByLabelText('복구 코드')))
    await user.type(within(box).getByLabelText('비밀번호'), 'pw')
    await user.type(within(box).getByLabelText('복구 코드'), CODES[0]!)
    await user.click(within(box).getByRole('button', { name: '확인' }))
    await waitFor(() => expect(sent(api, '/api/auth/confirm')).toEqual([{ password: 'pw', recoveryCode: CODES[0] }]))
  })

  test('adds the app in a window and shows the codes there', async () => {
    const { user, api } = await show(overview({ enabled: false, totp: null, passkeys: [], recoveryCodesLeft: 0 }), {
      'POST /api/auth/totp/setup': SETUP,
      'POST /api/auth/totp': { ...ENTERED, recoveryCodes: CODES },
    })
    await press(user, '등록')
    const box = await dialog('인증 앱 등록')
    await typeCode(user, '123456')
    await user.click(within(box).getByRole('button', { name: '등록' }))
    const codes = await dialog('복구 코드')
    expect(within(codes).getByText(CODES[1]!)).toBeTruthy()
    // 누르지 않고 지나갈 수 없다.
    await user.keyboard('{Escape}')
    expect(screen.getByRole('dialog', { name: '복구 코드' })).toBeTruthy()
    await user.click(within(codes).getByRole('button', { name: '완료' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(api.find('GET', '/api/auth/security')).toHaveLength(2))
  })

  test('warns that new recovery codes end the old ones', async () => {
    const { user } = await show(overview(), { 'POST /api/auth/recovery-codes': { recoveryCodes: CODES } })
    await press(user, '새로 발급')
    const question = await screen.findByRole('dialog', { name: '복구 코드를 새로 발급할까요?' })
    expect(question.textContent).toContain('모두 사용할 수 없게 됩니다')
    await user.click(within(question).getByRole('button', { name: '새로 발급' }))
    expect(await dialog('복구 코드')).toBeTruthy()
  })

  test('adds a passkey, and says when this device already has one', async () => {
    const credentials = withPasskeys()
    credentials.create.mockRejectedValueOnce(new DOMException('again', 'InvalidStateError'))
    const { api, user } = await show(overview(), {
      'POST /api/auth/passkeys/options': OPTIONS,
      'POST /api/auth/passkeys': { ...ENTERED, recoveryCodes: null },
    })
    await press(user, '패스키 추가')
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('이미 등록한 패스키입니다.'))
    await waitFor(() => expect(isOff(screen.getByRole('button', { name: '패스키 추가' }))).toBe(false))
    await press(user, '패스키 추가')
    await waitFor(() => expect(api.find('GET', '/api/auth/security')).toHaveLength(2))
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
