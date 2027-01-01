import type { ProjectSummary, TokenInfo } from '@mintage/core/light'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter, Route, Routes } from 'react-router'

import { Tokens } from '../src/pages/Tokens.tsx'
import { fakeApi, json, renderRoute } from './fake-api.tsx'

afterEach(() => vi.unstubAllGlobals())

const project = (name: string): ProjectSummary => ({
  name,
  configVersion: 1,
  outputs: { done: 0, pending: 0, failed: 0 },
  sourceSlots: 0,
  updatedAt: '2026-12-01T10:00:00.000Z',
})

const TOKENS: TokenInfo[] = [
  {
    id: 't1',
    name: 'bookshop CI',
    scope: 'push',
    project: 'tote-notes',
    createdAt: '2026-12-03T10:00:00.000Z',
    lastUsedAt: '2026-12-03T11:00:00.000Z',
    expiresAt: null,
  },
  {
    id: 't2',
    name: 'wirebound 다운로드',
    scope: 'read',
    project: null,
    createdAt: '2026-12-03T10:00:00.000Z',
    lastUsedAt: null,
    expiresAt: null,
  },
]

const SECRET = 'ms_secret-value-shown-once'

const previous = (over: Partial<TokenInfo> = {}): TokenInfo => ({
  id: 'previous-admin-token',
  name: '이전 관리자 토큰',
  scope: 'admin',
  project: null,
  createdAt: '2027-01-01T00:00:00.000Z',
  lastUsedAt: null,
  expiresAt: '2027-04-01T00:00:00.000Z',
  ...over,
})

/** 토큰을 발급하는 창을 연다. */
async function openIssue(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: '토큰 발급' }))
  return screen.findByRole('dialog', { name: '토큰 발급' })
}

const ROUTES = {
  'GET /tokens': TOKENS,
  'GET /projects': [project('tote-notes'), project('wirebound')],
}

test('offers three permissions, and an admin token covers every project', async () => {
  const api = fakeApi({
    ...ROUTES,
    'POST /tokens': () => json({ id: 't5', name: 'laptop', scope: 'admin', project: null, token: SECRET }, 201),
  })
  const user = userEvent.setup()
  renderRoute('/tokens', '/tokens', <Tokens />)
  const dialog = await openIssue(user)
  const scope = within(dialog).getByLabelText('권한') as HTMLSelectElement
  expect([...scope.options].map((o) => [o.value, o.textContent])).toEqual([
    ['read', '읽기'],
    ['push', '업로드'],
    ['admin', '관리자'],
  ])
  const projects = within(dialog).getByLabelText('프로젝트') as HTMLSelectElement
  await waitFor(() => expect(projects.options).toHaveLength(3))
  expect([...projects.options].map((o) => o.textContent)).toEqual(['모든 프로젝트', 'tote-notes', 'wirebound'])

  // 프로젝트를 고른 뒤 관리자로 바꾸면 고른 것을 보내지 않는다.
  await user.type(within(dialog).getByLabelText('이름'), 'laptop')
  await user.selectOptions(projects, 'wirebound')
  await user.selectOptions(scope, 'admin')
  expect([projects.disabled, projects.value]).toEqual([true, ''])
  await user.click(within(dialog).getByRole('button', { name: '발급' }))
  await waitFor(() => expect(api.find('POST', '/tokens')).toHaveLength(1))
  expect(JSON.parse(api.find('POST', '/tokens')[0].init.body as string)).toEqual({ name: 'laptop', scope: 'admin' })
})

test('asks for a name before sending anything', async () => {
  const api = fakeApi(ROUTES)
  const user = userEvent.setup()
  renderRoute('/tokens', '/tokens', <Tokens />)
  const dialog = await openIssue(user)
  await user.click(within(dialog).getByRole('button', { name: '발급' }))
  expect((await within(dialog).findByRole('alert')).textContent).toBe('토큰 이름을 입력하세요.')
  expect(api.find('POST', '/tokens')).toHaveLength(0)
})

describe('the admin token of an upgraded server', () => {
  const show = (token: TokenInfo) => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-05T03:00:00.000Z') })
    fakeApi({ ...ROUTES, 'GET /tokens': [token, ...TOKENS] })
    renderRoute('/tokens', '/tokens', <Tokens />)
  }
  afterEach(() => void vi.useRealTimers())

  test.each([
    ['used today', '2027-01-05T00:12:00.000Z', /오늘도 사용했습니다.*새 토큰으로 교체하세요/],
    ['used before', '2027-01-04T09:40:00.000Z', /마지막 사용: 어제 \d\d:\d\d.*새 토큰으로 교체하세요/],
    ['not used', null, /사용 기록이 없습니다.*폐기하세요/],
  ])('says when it ends and whether something still uses it: %s', async (_, lastUsedAt, text) => {
    show(previous({ lastUsedAt }))
    expect(await screen.findByText('이전 관리자 토큰이 4월 1일에 만료됩니다')).toBeTruthy()
    expect(screen.getByText(text)).toBeTruthy()
    const row = screen.getByRole('row', { name: /이전 관리자 토큰/ })
    expect(within(row).getByText('관리자')).toBeTruthy()
    expect(within(row).getByText('2027-04-01')).toBeTruthy()
  })

  test('says it ended once it did', async () => {
    show(previous({ expiresAt: '2027-01-05T02:00:00.000Z' }))
    expect(await screen.findByText('이전 관리자 토큰이 만료되었습니다')).toBeTruthy()
    expect(within(screen.getByRole('row', { name: /이전 관리자 토큰/ })).getByText('만료됨')).toBeTruthy()
  })

  test('is not mentioned on a server that never had one', async () => {
    fakeApi(ROUTES)
    renderRoute('/tokens', '/tokens', <Tokens />)
    const row = await screen.findByRole('row', { name: /bookshop CI/ })
    expect(within(row).getByText('업로드, tote-notes 프로젝트')).toBeTruthy()
    expect(within(row).getByText('2026-12-03')).toBeTruthy()
    expect(screen.queryByText(/이전 관리자 토큰/)).toBeNull()
  })
})

test('token secret shown once and cleared on leave', async () => {
  const api = fakeApi({
    ...ROUTES,
    'POST /tokens': () => json({ id: 't3', name: 'keyring CI', scope: 'read', project: 'wirebound', token: SECRET }, 201),
  })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const user = userEvent.setup()
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/tokens']}>
        <Routes>
          <Route path="/tokens" element={<Tokens />} />
          <Route path="/elsewhere" element={<Link to="/tokens">토큰으로</Link>} />
        </Routes>
        <Link to="/elsewhere">다른 화면</Link>
      </MemoryRouter>
    </QueryClientProvider>,
  )

  const form = await openIssue(user)
  await user.type(within(form).getByLabelText('이름'), 'keyring CI')
  const projects = within(form).getByLabelText('프로젝트') as HTMLSelectElement
  await waitFor(() => expect(projects.options).toHaveLength(3))
  await user.selectOptions(projects, 'wirebound')
  await user.click(within(form).getByRole('button', { name: '발급' }))

  await waitFor(() => expect(api.find('POST', '/tokens')).toHaveLength(1))
  expect(JSON.parse(api.find('POST', '/tokens')[0].init.body as string)).toEqual({
    name: 'keyring CI',
    scope: 'read',
    project: 'wirebound',
  })
  const box = await screen.findByRole('region', { name: '토큰은 지금만 볼 수 있습니다. 복사해 두세요.' })
  // 가리지 않고 값 전체를 보인다. 고칠 수는 없다.
  const secret = within(box).getByRole('textbox', { name: '발급한 토큰' }) as HTMLTextAreaElement
  expect(secret.value).toBe(SECRET)
  expect(secret.readOnly).toBe(true)
  expect(within(box).getByText('토큰은 지금만 볼 수 있습니다. 복사해 두세요.')).toBeTruthy()
  expect(within(box).getByRole('button', { name: '복사' })).toBeTruthy()
  expect(within(box).getByText('MINTAGE_TOKEN')).toBeTruthy()

  // 평문은 질의·변경 캐시에 남지 않는다.
  const cached = JSON.stringify([
    client
      .getQueryCache()
      .getAll()
      .map((q) => q.state.data),
    client
      .getMutationCache()
      .getAll()
      .map((m) => m.state.data),
  ])
  expect(cached).not.toContain(SECRET)
  expect(window.location.href).not.toContain(SECRET)

  await user.click(screen.getByRole('link', { name: '다른 화면' }))
  await user.click(await screen.findByRole('link', { name: '토큰으로' }))
  await screen.findByRole('button', { name: '토큰 발급' })
  expect(screen.queryByRole('textbox', { name: '발급한 토큰' })).toBeNull()
  expect(document.body.innerHTML).not.toContain(SECRET)
})

test('all-projects token is issued without a project', async () => {
  const api = fakeApi({
    ...ROUTES,
    'POST /tokens': () => json({ id: 't4', name: 'laptop', scope: 'push', project: null, token: SECRET }, 201),
  })
  const user = userEvent.setup()
  renderRoute('/tokens', '/tokens', <Tokens />)
  const form = await openIssue(user)
  await user.type(within(form).getByLabelText('이름'), 'laptop')
  await user.selectOptions(within(form).getByLabelText('권한'), 'push')
  await user.click(within(form).getByRole('button', { name: '발급' }))
  await waitFor(() => expect(api.find('POST', '/tokens')).toHaveLength(1))
  expect(JSON.parse(api.find('POST', '/tokens')[0].init.body as string)).toEqual({ name: 'laptop', scope: 'push' })
})

test('copied notice resets for a newly issued token', async () => {
  let n = 0
  fakeApi({
    ...ROUTES,
    'POST /tokens': () => {
      n += 1
      return json({ id: `new-${n}`, name: `ci-${n}`, scope: 'read', project: null, token: `${SECRET}-${n}` }, 201)
    },
  })
  const user = userEvent.setup()
  renderRoute('/tokens', '/tokens', <Tokens />)
  const issue = async (name: string) => {
    const form = await openIssue(user)
    await user.type(within(form).getByLabelText('이름'), name)
    await user.click(within(form).getByRole('button', { name: '발급' }))
  }

  await issue('ci-1')
  const first = (await screen.findByDisplayValue(`${SECRET}-1`)).closest('section')!
  await user.click(within(first).getByRole('button', { name: '복사' }))
  expect((await within(first).findByRole('status')).textContent).toBe('복사했습니다')
  expect(await navigator.clipboard.readText()).toBe(`${SECRET}-1`)

  // 두 번째 토큰은 아직 복사하지 않았다. 앞 토큰의 「복사했습니다」 가 남으면 안 된다.
  await issue('ci-2')
  const second = (await screen.findByDisplayValue(`${SECRET}-2`)).closest('section')!
  expect(within(second).getByRole('status').textContent).toBe('')
})

test('a blocked clipboard keeps the token on screen, selected, and says so', async () => {
  fakeApi({ ...ROUTES, 'POST /tokens': () => json({ id: 't9', name: 'ci', scope: 'read', project: null, token: SECRET }, 201) })
  const user = userEvent.setup()
  renderRoute('/tokens', '/tokens', <Tokens />)
  const form = await openIssue(user)
  await user.type(within(form).getByLabelText('이름'), 'ci')
  await user.click(within(form).getByRole('button', { name: '발급' }))
  const secret = (await screen.findByRole('textbox', { name: '발급한 토큰' })) as HTMLTextAreaElement
  vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new Error('denied'))
  await user.click(within(secret.closest('section')!).getByRole('button', { name: '복사' }))
  expect((await within(secret.closest('section')!).findByRole('status')).textContent).toContain('복사하지 못했습니다')
  expect(secret.value.slice(secret.selectionStart, secret.selectionEnd)).toBe(SECRET)
})

test('revoke asks confirmation', async () => {
  const api = fakeApi({ ...ROUTES, 'DELETE /tokens/t2': () => new Response(null, { status: 204 }) })
  const user = userEvent.setup()
  renderRoute('/tokens', '/tokens', <Tokens />)

  const row = await screen.findByRole('row', { name: /wirebound 다운로드/ })
  expect(within(row).getByText('사용 기록 없음')).toBeTruthy()
  expect(within(row).getByText('읽기')).toBeTruthy()

  await user.click(within(row).getByRole('button', { name: '폐기' }))
  let dialog = screen.getByRole('alertdialog', { name: '‘wirebound 다운로드’ 토큰을 폐기할까요?' })
  expect(dialog.textContent).toContain('wirebound 다운로드')
  await user.click(within(dialog).getByRole('button', { name: '취소' }))
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(api.find('DELETE', '/tokens/t2')).toHaveLength(0)

  await user.click(within(row).getByRole('button', { name: '폐기' }))
  dialog = screen.getByRole('alertdialog', { name: '‘wirebound 다운로드’ 토큰을 폐기할까요?' })
  await user.click(within(dialog).getByRole('button', { name: '폐기' }))
  await waitFor(() => expect(api.find('DELETE', '/tokens/t2')).toHaveLength(1))
})
