import { act, screen, within } from '@testing-library/react'

import { Outputs } from '../src/pages/Outputs.tsx'
import { fakeApi, json, renderRoute } from './fake-api.tsx'
import { output } from './outputs-fixture.ts'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const renderOutputs = () => renderRoute('/p/demo/outputs', '/p/:p/outputs', <Outputs />)

test('outputs polls while pending and stops when done', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  let calls = 0
  const pending = output({ profile: 'og', locale: 'en' }, { status: 'pending' })
  const done = output({ profile: 'og', locale: 'en' })
  const a = fakeApi({ 'GET /projects/demo/outputs': () => json(++calls === 1 ? [pending] : [done]) })
  renderOutputs()

  const card = (await screen.findByText('og/-/-/en')).closest('article')!
  expect(within(card).getByText('생성 중')).toBeTruthy()
  expect(a.find('GET', '/projects/demo/outputs')).toHaveLength(1)

  await act(() => vi.advanceTimersByTimeAsync(2000))
  // 끝나면 배지가 사라지고 요약이 바뀐다.
  expect(await screen.findByText('완료 1')).toBeTruthy()
  expect(within(screen.getByText('og/-/-/en').closest('article')!).queryByText('생성 중')).toBeNull()
  expect(a.find('GET', '/projects/demo/outputs')).toHaveLength(2)

  // 생성 중인 것이 없으면 더 부르지 않는다.
  await act(() => vi.advanceTimersByTimeAsync(10_000))
  expect(a.find('GET', '/projects/demo/outputs')).toHaveLength(2)
})

test('failed output shows reason text', async () => {
  fakeApi({
    'GET /projects/demo/outputs': [
      output({ profile: 'appstore', shot: 'list', device: 'ipad-13', locale: 'en' }, { status: 'failed', error: '변수 없음: title (en)' }),
      output({ profile: 'readme-banner', locale: 'en' }),
    ],
  })
  renderOutputs()

  const failed = (await screen.findByText('appstore/list/ipad-13/en')).closest('article')!
  expect(within(failed).getByText('실패')).toBeTruthy()
  expect(within(failed).getByText('변수 없음: title (en)')).toBeTruthy()

  // 프로필마다 묶고, 파일은 다운로드 링크로 낸다.
  const banner = screen.getByRole('region', { name: 'readme-banner' })
  const link = within(banner).getByRole('link', { name: /readme-banner\.png/ })
  expect(link.getAttribute('href')).toBe(
    '/api/v1/orgs/default/projects/demo/outputs/readme-banner%2F-%2F-%2Fen/files?name=readme-banner.png',
  )
  expect(link.hasAttribute('download')).toBe(true)
})
