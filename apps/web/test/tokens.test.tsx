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
    name: 'tote-notes CI',
    scope: 'push',
    project: 'tote-notes',
    createdAt: '2026-12-03T10:00:00.000Z',
    lastUsedAt: '2026-12-03T11:00:00.000Z',
  },
  { id: 't2', name: 'wirebound 다운로드', scope: 'read', project: null, createdAt: '2026-12-03T10:00:00.000Z', lastUsedAt: null },
]

const SECRET = 'ms_secret-value-shown-once'

const ROUTES = {
  'GET /tokens': TOKENS,
  'GET /projects': [project('tote-notes'), project('wirebound')],
}

test('token scope options are read and push only', async () => {
  fakeApi(ROUTES)
  renderRoute('/tokens', '/tokens', <Tokens />)
  const form = await screen.findByRole('form', { name: '새 토큰' })

  const scope = within(form).getByLabelText('범위') as HTMLSelectElement
  expect([...scope.options].map((o) => o.value)).toEqual(['read', 'push'])
  const projects = within(form).getByLabelText('프로젝트') as HTMLSelectElement
  await waitFor(() => expect(projects.options).toHaveLength(3))
  expect([...projects.options].map((o) => o.textContent)).toEqual(['모든 프로젝트', 'tote-notes', 'wirebound'])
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

  const form = await screen.findByRole('form', { name: '새 토큰' })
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
  const secret = await screen.findByText(SECRET)
  const box = secret.closest('section')!
  expect(within(box).getByText('한 번만 보여요. 지금 복사해 두세요.')).toBeTruthy()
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
  await screen.findByRole('form', { name: '새 토큰' })
  expect(screen.queryByText(SECRET)).toBeNull()
})

test('all-projects token is issued without a project', async () => {
  const api = fakeApi({
    ...ROUTES,
    'POST /tokens': () => json({ id: 't4', name: 'laptop', scope: 'push', project: null, token: SECRET }, 201),
  })
  const user = userEvent.setup()
  renderRoute('/tokens', '/tokens', <Tokens />)
  const form = await screen.findByRole('form', { name: '새 토큰' })
  await user.type(within(form).getByLabelText('이름'), 'laptop')
  await user.selectOptions(within(form).getByLabelText('범위'), 'push')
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
  const form = await screen.findByRole('form', { name: '새 토큰' })
  const issue = async (name: string) => {
    await user.clear(within(form).getByLabelText('이름'))
    await user.type(within(form).getByLabelText('이름'), name)
    await user.click(within(form).getByRole('button', { name: '발급' }))
  }

  await issue('ci-1')
  const first = (await screen.findByText(`${SECRET}-1`)).closest('section')!
  await user.click(within(first).getByRole('button', { name: '복사' }))
  expect(await within(first).findByText('복사했어요.')).toBeTruthy()

  // 두 번째 토큰은 아직 복사하지 않았다. 앞 토큰의 「복사했어요」 가 남으면 안 된다.
  await issue('ci-2')
  const second = (await screen.findByText(`${SECRET}-2`)).closest('section')!
  expect(within(second).queryByText('복사했어요.')).toBeNull()
})

test('revoke asks confirmation', async () => {
  const api = fakeApi({ ...ROUTES, 'DELETE /tokens/t2': () => new Response(null, { status: 204 }) })
  const user = userEvent.setup()
  renderRoute('/tokens', '/tokens', <Tokens />)

  const row = await screen.findByRole('row', { name: /wirebound 다운로드/ })
  expect(within(row).getByText('사용 안 함')).toBeTruthy()
  expect(within(row).getByText('모든 프로젝트')).toBeTruthy()

  await user.click(within(row).getByRole('button', { name: '폐기' }))
  let dialog = screen.getByRole('dialog', { name: '토큰 폐기' })
  expect(dialog.textContent).toContain('wirebound 다운로드')
  await user.click(within(dialog).getByRole('button', { name: '취소' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(api.find('DELETE', '/tokens/t2')).toHaveLength(0)

  await user.click(within(row).getByRole('button', { name: '폐기' }))
  dialog = screen.getByRole('dialog', { name: '토큰 폐기' })
  await user.click(within(dialog).getByRole('button', { name: '폐기' }))
  await waitFor(() => expect(api.find('DELETE', '/tokens/t2')).toHaveLength(1))
})
