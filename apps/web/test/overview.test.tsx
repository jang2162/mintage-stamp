import type { ProjectDetail } from '@mintage/core/light'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'

import { Overview } from '../src/pages/Overview.tsx'
import { queryKeys } from '../src/queries.ts'
import { fakeApi, isOff, json, renderRoute } from './fake-api.tsx'

afterEach(() => vi.unstubAllGlobals())

const DETAIL: ProjectDetail = {
  name: 'demo',
  configVersion: 7,
  outputs: { done: 22, pending: 2, failed: 1 },
  sourceSlots: 3,
  updatedAt: '2026-12-01T10:00:00.000Z',
  recentJobs: [
    { outputId: 'og/en', status: 'failed', error: '변수 없음: title', updatedAt: '2026-12-01T10:00:00.000Z' },
    { outputId: 'readme-banner', status: 'done', error: null, updatedAt: '2026-12-01T09:00:00.000Z' },
  ],
}

test('overview shows recent failures with reason', async () => {
  fakeApi({ 'GET /projects/demo': DETAIL })
  renderRoute('/p/demo', '/p/:p', <Overview />)

  const jobs = await screen.findByRole('region', { name: '최근 작업' })
  const failed = within(jobs).getByText('og/en').closest('li')!
  expect(within(failed).getByText('실패')).toBeTruthy()
  expect(within(failed).getByText('변수 없음: title')).toBeTruthy()
  const done = within(jobs).getByText('readme-banner').closest('li')!
  expect(within(done).getByText('완료')).toBeTruthy()
})

test('overview shows status summary and shortcuts', async () => {
  fakeApi({ 'GET /projects/demo': DETAIL })
  renderRoute('/p/demo', '/p/:p', <Overview />)

  const summary = await screen.findByRole('region', { name: '상태 요약' })
  expect(within(summary).getByText('완료된 산출물').nextSibling?.textContent).toBe('22')
  expect(within(summary).getByText('생성 중').nextSibling?.textContent).toBe('2')
  expect(within(summary).getByText('실패').nextSibling?.textContent).toBe('1')
  expect(within(summary).getByText('설정 판').nextSibling?.textContent).toBe('v7')
  expect(screen.getByRole('link', { name: '원본 올리기' }).getAttribute('href')).toBe('/p/demo/sources')
  expect(screen.getByRole('link', { name: '설정 편집' }).getAttribute('href')).toBe('/p/demo/config')
  expect(screen.getByRole('link', { name: '산출물 전체 보기' }).getAttribute('href')).toBe('/p/demo/outputs')
})

test('overview says when there is no job yet', async () => {
  fakeApi({ 'GET /projects/demo': { ...DETAIL, recentJobs: [] } })
  renderRoute('/p/demo', '/p/:p', <Overview />)
  expect(await screen.findByText('아직 작업이 없어요.')).toBeTruthy()
})

function renderWithClient() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(queryKeys.projects, [])
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/p/demo']}>
        <Routes>
          <Route path="/p/:p" element={<Overview />} />
          <Route path="/" element={<p>프로젝트 목록 화면</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return client
}

async function openDelete(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByRole('region', { name: '상태 요약' })
  await user.click(screen.getByRole('button', { name: '프로젝트 지우기' }))
  return screen.getByRole('alertdialog', { name: '프로젝트 지우기' })
}

test('delete button stays disabled until the typed name matches', async () => {
  const api = fakeApi({ 'GET /projects/demo': DETAIL })
  const user = userEvent.setup()
  renderWithClient()
  const dialog = await openDelete(user)
  // 묶인 토큰이 함께 폐기된다는 것을 알린다.
  expect(dialog.textContent).toContain('토큰')
  const confirm = within(dialog).getByRole('button', { name: '지우기' })
  expect(isOff(confirm)).toBe(true)
  const input = within(dialog).getByLabelText('프로젝트 이름을 그대로 입력')
  await user.type(input, 'dem')
  expect(isOff(confirm)).toBe(true)
  await user.type(input, 'o ')
  expect(isOff(confirm)).toBe(true)
  await user.clear(input)
  await user.type(input, 'demo')
  expect(isOff(confirm)).toBe(false)
  // 이름을 다 치고 습관으로 누른 Enter 로는 지우지 않는다.
  await user.keyboard('{Enter}')
  expect(api.find('DELETE', '/projects/demo')).toHaveLength(0)
  await user.click(within(dialog).getByRole('button', { name: '취소' }))
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(api.find('DELETE', '/projects/demo')).toHaveLength(0)
})

test('delete project sends confirm, navigates to the list and invalidates projects', async () => {
  const api = fakeApi({ 'GET /projects/demo': DETAIL, 'DELETE /projects/demo': () => new Response(null, { status: 204 }) })
  const user = userEvent.setup()
  const client = renderWithClient()
  const dialog = await openDelete(user)
  await user.type(within(dialog).getByLabelText('프로젝트 이름을 그대로 입력'), 'demo')
  await user.click(within(dialog).getByRole('button', { name: '지우기' }))

  expect(await screen.findByText('프로젝트 목록 화면')).toBeTruthy()
  const calls = api.find('DELETE', '/projects/demo')
  expect(calls).toHaveLength(1)
  expect(JSON.parse(calls[0].init.body as string)).toEqual({ confirm: 'demo' })
  expect(client.getQueryState(queryKeys.projects)?.isInvalidated).toBe(true)
  // 지운 프로젝트의 상세를 다시 부르지 않는다.
  await waitFor(() => expect(client.getQueryState(queryKeys.project('demo'))).toBeUndefined())
  expect(api.find('GET', '/projects/demo')).toHaveLength(1)
})

test('delete project shows the server error', async () => {
  fakeApi({
    'GET /projects/demo': DETAIL,
    'DELETE /projects/demo': () =>
      json({ error: { code: 'confirm_mismatch', message: '본문 confirm 이 프로젝트 이름과 같아야 한다' } }, 400),
  })
  const user = userEvent.setup()
  renderWithClient()
  const dialog = await openDelete(user)
  await user.type(within(dialog).getByLabelText('프로젝트 이름을 그대로 입력'), 'demo')
  await user.click(within(dialog).getByRole('button', { name: '지우기' }))
  expect((await within(dialog).findByRole('alert')).textContent).toContain('confirm 이 프로젝트 이름과 같아야 한다')
  expect(screen.queryByText('프로젝트 목록 화면')).toBeNull()
})
