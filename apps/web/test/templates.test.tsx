import type { TemplateInfo } from '@mintage/core/light'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { Templates } from '../src/pages/Templates.tsx'
import { fakeApi, json, renderRoute } from './fake-api.tsx'
import { output } from './outputs-fixture.ts'

afterEach(() => vi.unstubAllGlobals())

const TEMPLATES: TemplateInfo[] = [
  {
    name: 'banner-basic',
    builtin: true,
    size: [1280, 320],
    updatedAt: null,
    version: 0,
    usedBy: [{ profile: 'readme-banner', shots: null }],
  },
  { name: 'og-basic', builtin: true, size: [1200, 630], updatedAt: null, version: 0, usedBy: [] },
  {
    name: 'frame-dark',
    builtin: false,
    size: [1290, 2796],
    updatedAt: '2026-12-01T10:00:00.000Z',
    version: 3,
    usedBy: [{ profile: 'appstore', shots: ['home', 'list'] }],
  },
]

const renderTemplates = () => renderRoute('/p/demo/templates', '/p/:p/templates', <Templates />)

test('template preview falls back to placeholder', async () => {
  fakeApi({
    'GET /projects/demo/templates': TEMPLATES,
    // appstore 는 아직 만든 파일이 없다.
    'GET /projects/demo/outputs': [
      output({ profile: 'readme-banner', locale: 'en' }),
      output({ profile: 'appstore', shot: 'home', device: 'iphone-6.9', locale: 'ko' }, { status: 'pending', files: [] }),
    ],
  })
  renderTemplates()

  const banner = (await screen.findByText('builtin/banner-basic')).closest('article')!
  // 쓰는 산출물의 이미지가 있으면 그것을 쓰고 자리표시는 없다.
  expect(within(banner).queryByRole('img', { name: '1280×320 자리표시' })).toBeNull()
  const img = within(banner).getByRole('img', { name: 'builtin/banner-basic' })
  expect(img.getAttribute('src')).toBe('/api/v1/projects/demo/outputs/readme-banner%2F-%2F-%2Fen/files?name=readme-banner.png')
  expect(within(banner).getByText('쓰는 프로필: readme-banner')).toBeTruthy()

  const frame = screen.getByText('project/frame-dark').closest('article')!
  expect(within(frame).queryByRole('img', { name: 'project/frame-dark' })).toBeNull()
  expect(within(frame).getByRole('img', { name: '1290×2796 자리표시' })).toBeTruthy()

  const og = screen.getByText('builtin/og-basic').closest('article')!
  expect(within(og).getByText('쓰는 프로필 없음')).toBeTruthy()
})

test('template upload shows 422 issues', async () => {
  const a = fakeApi({
    'GET /projects/demo/templates': TEMPLATES,
    'GET /projects/demo/outputs': [],
    'PUT /projects/demo/templates/frame-light': () =>
      json(
        {
          error: {
            code: 'invalid_template',
            message: '템플릿이 올바르지 않다',
            issues: [{ path: 'layers.0.type', message: '알 수 없는 레이어 종류' }],
          },
        },
        422,
      ),
  })
  const user = userEvent.setup()
  renderTemplates()

  const form = await screen.findByRole('form', { name: 'JSON 파일 올리기' })
  const file = new File(['{"size":[10,10],"layers":[{"type":"x"}]}'], 'frame-light.json', { type: 'application/json' })
  await user.upload(within(form).getByLabelText('JSON 파일'), file)
  // 이름은 파일 이름에서 채운다.
  expect((within(form).getByLabelText('템플릿 이름') as HTMLInputElement).value).toBe('frame-light')
  await user.click(within(form).getByRole('button', { name: '올리기' }))

  await waitFor(() => expect(a.find('PUT', '/projects/demo/templates/frame-light')).toHaveLength(1))
  const [put] = a.find('PUT', '/projects/demo/templates/frame-light')
  expect(put.init.body).toBe(file)
  expect(new Headers(put.init.headers).get('Content-Type')).toBe('application/json')
  // 목록에 없는 이름이라 새로 만들기다.
  expect(new Headers(put.init.headers).get('If-None-Match')).toBe('*')
  expect(new Headers(put.init.headers).get('If-Match')).toBeNull()
  const alert = await within(form).findByRole('alert')
  expect(alert.textContent).toContain('layers.0.type')
  expect(alert.textContent).toContain('알 수 없는 레이어 종류')
})

test('template upload over an existing name sends its listed version', async () => {
  const a = fakeApi({
    'GET /projects/demo/templates': TEMPLATES,
    'GET /projects/demo/outputs': [],
    'PUT /projects/demo/templates/frame-dark': { version: 4, outputs: 2, queued: 2, unchanged: 0, failed: 0, removed: 0 },
  })
  const user = userEvent.setup()
  renderTemplates()

  const form = await screen.findByRole('form', { name: 'JSON 파일 올리기' })
  // 목록이 뜬 뒤에 올린다.
  await screen.findByText('project/frame-dark')
  const file = new File(['{"size":[10,10],"layers":[]}'], 'frame-dark.json', { type: 'application/json' })
  await user.upload(within(form).getByLabelText('JSON 파일'), file)
  await user.click(within(form).getByRole('button', { name: '올리기' }))

  await waitFor(() => expect(a.find('PUT', '/projects/demo/templates/frame-dark')).toHaveLength(1))
  const [put] = a.find('PUT', '/projects/demo/templates/frame-dark')
  expect(new Headers(put.init.headers).get('If-Match')).toBe('"v3"')
  expect(new Headers(put.init.headers).get('If-None-Match')).toBeNull()
  expect(await within(form).findByText('project/frame-dark 로 올렸어요(판 4).')).toBeTruthy()
})
