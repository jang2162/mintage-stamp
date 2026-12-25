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
  // 끝난 작업에는 배지를 붙이지 않는다.
  expect(within(done).queryByText('완료')).toBeNull()
})

test('overview shows failures first and links to the pages', async () => {
  fakeApi({ 'GET /projects/demo': DETAIL })
  renderRoute('/p/demo', '/p/:p', <Overview />)

  const failed = await screen.findByRole('link', { name: '실패 1' })
  expect(failed.getAttribute('href')).toBe('/p/demo/outputs')
  expect(screen.getByRole('link', { name: '생성 중 2' }).getAttribute('href')).toBe('/p/demo/outputs')
  expect(failed.closest('p')!.textContent).toMatch(/^실패 1 · 생성 중 2 · 산출물 25 · 설정 v7 · 마지막 변경 /)
  expect(screen.getByRole('link', { name: '원본 업로드' }).getAttribute('href')).toBe('/p/demo/sources')
  expect(screen.getByRole('link', { name: '설정 편집' }).getAttribute('href')).toBe('/p/demo/config')
  expect(screen.getByRole('link', { name: '산출물 전체 보기' }).getAttribute('href')).toBe('/p/demo/outputs')
})

test('a project that did not load offers no upload or edit', async () => {
  fakeApi({ 'GET /projects/none': () => json({ error: { code: 'not_found', message: '프로젝트가 없습니다: none' } }, 404) })
  renderRoute('/p/none', '/p/:p', <Overview />)
  expect((await screen.findByRole('alert')).textContent).toContain('프로젝트가 없습니다: none')
  expect(screen.queryByRole('link', { name: '원본 업로드' })).toBeNull()
  expect(screen.queryByRole('link', { name: '설정 편집' })).toBeNull()
  expect(screen.getByRole('button', { name: '다시 시도' })).toBeTruthy()
})

test('overview says when there is no job yet', async () => {
  fakeApi({ 'GET /projects/demo': { ...DETAIL, recentJobs: [] } })
  renderRoute('/p/demo', '/p/:p', <Overview />)
  expect(await screen.findByText('작업이 없습니다')).toBeTruthy()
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
  await user.click(await screen.findByRole('button', { name: '삭제' }))
  return screen.getByRole('alertdialog', { name: '‘demo’ 프로젝트를 삭제할까요?' })
}

test('delete button stays disabled until the typed name matches', async () => {
  const api = fakeApi({ 'GET /projects/demo': DETAIL })
  const user = userEvent.setup()
  renderWithClient()
  const dialog = await openDelete(user)
  // 묶인 토큰이 함께 폐기된다는 것을 알린다.
  expect(dialog.textContent).toContain('토큰')
  const confirm = within(dialog).getByRole('button', { name: '삭제' })
  expect(isOff(confirm)).toBe(true)
  const input = within(dialog).getByLabelText('확인을 위해 프로젝트 이름을 입력하세요')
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
  await user.type(within(dialog).getByLabelText('확인을 위해 프로젝트 이름을 입력하세요'), 'demo')
  await user.click(within(dialog).getByRole('button', { name: '삭제' }))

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
      json({ error: { code: 'confirm_mismatch', message: '본문 confirm이 프로젝트 이름과 같아야 합니다' } }, 400),
  })
  const user = userEvent.setup()
  renderWithClient()
  const dialog = await openDelete(user)
  await user.type(within(dialog).getByLabelText('확인을 위해 프로젝트 이름을 입력하세요'), 'demo')
  await user.click(within(dialog).getByRole('button', { name: '삭제' }))
  expect((await within(dialog).findByRole('alert')).textContent).toContain('confirm이 프로젝트 이름과 같아야 합니다')
  expect(screen.queryByText('프로젝트 목록 화면')).toBeNull()
})
