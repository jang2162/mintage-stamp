import type { ProjectDetail } from '@mintage/core/light'
import { screen, within } from '@testing-library/react'

import { Overview } from '../src/pages/Overview.tsx'
import { fakeApi, renderRoute } from './fake-api.tsx'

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
