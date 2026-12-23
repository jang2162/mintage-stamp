import { parseRepoConfig, suggestOutputs, type ConfigResponse } from '@mintage/core/light'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { Connect } from '../src/pages/Connect.tsx'
import { fakeApi, renderRoute } from './fake-api.tsx'
import { INIT_OUTPUTS, INIT_SUGGESTED } from './outputs-fixture.ts'

afterEach(() => vi.unstubAllGlobals())

const CONFIG: ConfigResponse = {
  version: 4,
  config: {
    locales: ['ko', 'en'],
    defaultLocale: 'ko',
    profiles: {
      'readme-banner': { preset: 'github/readme-banner' },
      favicon: { preset: 'favicon' },
      appstore: { preset: 'appstore', devices: ['iphone-6.9', 'ipad-13'] },
      // 원본이 없어 산출물이 아직 없다.
      og: { preset: 'web/og' },
    },
  },
}

function renderConnect() {
  fakeApi({ 'GET /projects/demo/config': CONFIG, 'GET /projects/demo/outputs': INIT_OUTPUTS })
  return renderRoute('/p/demo/connect', '/p/:p/connect', <Connect />)
}

const pathInput = (profile: string) => screen.getByRole('textbox', { name: `${profile} 받을 경로` }) as HTMLInputElement

test('connect suggests same paths as init', async () => {
  renderConnect()
  await screen.findByRole('textbox', { name: 'appstore 받을 경로' })

  const shown = Object.fromEntries(Object.keys(INIT_SUGGESTED).map((profile) => [profile, pathInput(profile).value]))
  expect(shown).toEqual(suggestOutputs(INIT_OUTPUTS))
  expect(shown).toEqual(INIT_SUGGESTED)

  // 산출물이 없는 프로필은 고를 수 없다.
  const og = screen.getByRole('checkbox', { name: 'og' }) as HTMLInputElement
  expect(og.disabled).toBe(true)
  expect(og.checked).toBe(false)
  expect(screen.getByText('아직 산출물이 없어요')).toBeTruthy()

  // 아직 npm 에 없는 이름을 설치하라고 안내하지 않는다.
  expect(screen.queryByText('pnpm add -D mintage-stamp')).toBeNull()
  expect(screen.getByText(/아직 npm 에 없어요/)).toBeTruthy()

  // CLI 단계는 이 서버 주소와 프로젝트를 쓴다.
  expect(screen.getByText(`pnpm exec mintage login --server ${location.origin}`)).toBeTruthy()
  expect(screen.getByText('pnpm exec mintage init --project demo')).toBeTruthy()
})

test('connect flags invalid path', async () => {
  const user = userEvent.setup()
  renderConnect()
  const input = await screen.findByRole('textbox', { name: 'favicon 받을 경로' })

  await user.clear(input)
  await user.type(input, 'public/favicon.ico')
  // 한국어 안내가 앞에 오고 core 의 메시지는 자세한 내용으로 그 아래에 둔다.
  const lead = await screen.findByText('이 경로는 쓸 수 없어요')
  const detail = screen.getByText(/must end with \//)
  const error = lead.closest('[id]')!
  expect(error.contains(detail)).toBe(true)
  expect(input.getAttribute('aria-invalid')).toBe('true')
  expect(input.getAttribute('aria-describedby')?.split(' ')).toContain(error.id)
  expect((screen.getByRole('button', { name: '복사' }) as HTMLButtonElement).disabled).toBe(true)

  await user.clear(input)
  await user.type(input, 'public/')
  await waitFor(() => expect(screen.queryByText(/must end with \//)).toBeNull())
  expect(screen.queryByText('이 경로는 쓸 수 없어요')).toBeNull()
  expect(input.getAttribute('aria-invalid')).not.toBe('true')
})

test('generated mintage.json parses with parseRepoConfig', async () => {
  const user = userEvent.setup()
  renderConnect()
  await screen.findByRole('textbox', { name: 'appstore 받을 경로' })

  await user.click(screen.getByRole('checkbox', { name: 'favicon' }))
  await user.clear(pathInput('readme-banner'))
  await user.type(pathInput('readme-banner'), 'docs/images/banner.png')

  const preview = screen.getByRole('region', { name: 'mintage.json 미리보기' })
  const text = within(preview).getByTestId('mintage-json').textContent!
  expect(parseRepoConfig(JSON.parse(text))).toEqual({
    server: location.origin,
    project: 'demo',
    sources: {},
    outputs: { appstore: INIT_SUGGESTED.appstore, 'readme-banner': 'docs/images/banner.png' },
  })

  const writeText = vi.fn(() => Promise.resolve())
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  await user.click(screen.getByRole('button', { name: '복사' }))
  expect(writeText).toHaveBeenCalledWith(text)
  expect((await within(preview).findByRole('status')).textContent).toBe('복사했어요.')

  // 내용이 바뀌면 앞에서 복사한 표시가 걷힌다.
  await user.click(screen.getByRole('checkbox', { name: 'favicon' }))
  expect(within(preview).getByRole('status').textContent).toBe('')
})

test('a blocked clipboard is said, not hidden', async () => {
  const user = userEvent.setup()
  renderConnect()
  await screen.findByRole('textbox', { name: 'appstore 받을 경로' })
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('denied')) }, configurable: true })
  await user.click(screen.getByRole('button', { name: '복사' }))
  expect(await screen.findByRole('button', { name: /복사 실패/ })).toBeTruthy()
})
