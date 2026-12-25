import { builtinPresets, type ConfigResponse, type PresetInfo, type SourceInfo, type SourceVersionInfo } from '@mintage/core/light'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { Sources } from '../src/pages/Sources.tsx'
import { fakeApi, fileInput, json, renderRoute } from './fake-api.tsx'

afterEach(() => vi.unstubAllGlobals())

const CONFIG: ConfigResponse = {
  version: 3,
  config: {
    locales: ['ko', 'en'],
    defaultLocale: 'ko',
    profiles: {
      appstore: { preset: 'appstore', template: 'project/frame', shots: [{ id: 'home', sources: { screen: 'screen-home' } }] },
      og: { preset: 'web/og', template: 'project/card', sources: { logo: 'logo' } },
    },
  },
}

const source = (slot: string, locale: string, version: number): SourceInfo => ({
  slot,
  locale,
  hash: `${slot}${locale}`.padEnd(64, '0'),
  version,
  contentType: 'image/png',
  updatedAt: '2026-12-01T10:00:00.000Z',
})

const SOURCES = [source('logo', '*', 3), source('background', '*', 1)]

const VERSIONS: SourceVersionInfo[] = [
  {
    locale: '*',
    version: 3,
    hash: '3f9a'.padEnd(61, '0') + 'c21',
    contentType: 'image/svg+xml',
    size: 2048,
    updatedAt: '2026-12-01T10:00:00.000Z',
  },
  {
    locale: '*',
    version: 2,
    hash: '81be'.padEnd(61, '0') + '09d',
    contentType: 'image/png',
    size: 4096,
    updatedAt: '2026-11-30T10:00:00.000Z',
  },
]

const PRESETS: PresetInfo[] = builtinPresets.list().map((p) => ({ ...p, builtin: true, usedBy: [] }))

const imageTemplate = (...slots: string[]) => ({ size: [100, 100], layers: slots.map((slot) => ({ type: 'image', slot })) })

function api(extra: Record<string, unknown> = {}) {
  return fakeApi({
    'GET /projects/demo/config': CONFIG,
    'GET /projects/demo/sources': SOURCES,
    'GET /presets': PRESETS,
    'GET /projects/demo/templates/frame': imageTemplate('screen'),
    'GET /projects/demo/templates/card': imageTemplate('logo'),
    ...extra,
  })
}

function renderSources() {
  return renderRoute('/p/demo/sources', '/p/:p/sources', <Sources />)
}

/** 브라우저가 파일을 끌어 놓을 때 내는 이벤트. jsdom 에는 DataTransfer 가 없어 ui 의 놓는 자리가 읽는 만큼만 흉내 낸다. */
function dropFile(target: HTMLElement, file: File) {
  const item = { kind: 'file', type: file.type, getAsFile: () => file, webkitGetAsEntry: () => ({ isFile: true, isDirectory: false }) }
  const dataTransfer = { files: [file], items: [item], types: ['Files'], effectAllowed: 'all', dropEffect: 'none', getData: () => '' }
  for (const type of ['dragEnter', 'dragOver', 'drop'] as const) fireEvent[type](target, { dataTransfer })
}

test('a project that did not load offers no upload', async () => {
  const missing = () => json({ error: { code: 'not_found', message: '프로젝트가 없습니다: demo' } }, 404)
  api({ 'GET /projects/demo/config': missing, 'GET /projects/demo/sources': missing })
  renderSources()
  expect((await screen.findByRole('alert')).textContent).toContain('프로젝트가 없습니다: demo')
  expect(screen.queryByRole('button', { name: '새 슬롯에 업로드' })).toBeNull()
})

test('sources lists referenced but missing slot', async () => {
  api()
  renderSources()

  const missing = await screen.findByRole('row', { name: /screen-home/ })
  // 칸에도 「없음」 이 있다. 자리 이름 옆의 표시만 본다.
  const slotHeader = (row: HTMLElement) => within(within(row).getByRole('rowheader'))
  expect(slotHeader(missing).getByText('없음')).toBeTruthy()
  expect(within(missing).getByText('appstore')).toBeTruthy()

  const logo = screen.getByRole('row', { name: /^logo/ })
  expect(slotHeader(logo).queryByText('없음')).toBeNull()
  expect(within(logo).getByText('og')).toBeTruthy()
  const background = screen.getByRole('row', { name: /background/ })
  expect(within(background).getByText('사용하는 프로필 없음')).toBeTruthy()
  expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['슬롯', '공통', 'ko (기본)', 'en'])
})

test('upload sends bytes to slot and locale', async () => {
  const uploaded = { ...source('screen-home', 'en', 1), created: true }
  const a = api({
    'PUT /projects/demo/sources/screen-home': () => json(uploaded, 201),
    'PUT /projects/demo/sources/logo': () => json(uploaded, 201),
  })
  const user = userEvent.setup()
  renderSources()

  await user.click(await screen.findByRole('button', { name: 'screen-home · en' }))
  const panel = screen.getByRole('complementary', { name: '선택한 원본' })
  const file = new File([new Uint8Array([137, 80, 78, 71])], 'home.png', { type: 'image/png' })
  await user.upload(fileInput(panel), file)

  await waitFor(() => expect(a.find('PUT', '/projects/demo/sources/screen-home')).toHaveLength(1))
  const [put] = a.find('PUT', '/projects/demo/sources/screen-home')
  expect(put.search.get('locale')).toBe('en')
  expect(put.init.body).toBe(file)

  await user.click(screen.getByRole('button', { name: 'logo · 공통' }))
  const dropped = new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' })
  // 고른 칸이 바뀌면 패널을 새로 그리므로 다시 찾는다.
  const logoPanel = screen.getByRole('complementary', { name: '선택한 원본' })
  dropFile(within(logoPanel).getByText(/끌어다 놓거나/), dropped)
  await waitFor(() => expect(a.find('PUT', '/projects/demo/sources/logo')).toHaveLength(1))
  const [drop] = a.find('PUT', '/projects/demo/sources/logo')
  expect(drop.search.get('locale')).toBe('*')
  expect(drop.init.body).toBe(dropped)
})

test('upload shows the server rejection', async () => {
  api({
    'PUT /projects/demo/sources/logo': () => json({ error: { code: 'unsupported_media', message: 'PNG·JPEG·WebP·SVG 만 받는다' } }, 415),
  })
  const user = userEvent.setup()
  renderSources()
  await user.click(await screen.findByRole('button', { name: 'logo · ko (기본)' }))
  await user.upload(
    fileInput(screen.getByRole('complementary', { name: '선택한 원본' })),
    new File(['GIF89a'], 'a.png', { type: 'image/png' }),
  )
  expect((await screen.findByRole('alert')).textContent).toContain('PNG·JPEG·WebP·SVG 만 받는다')
})

test('version history expands', async () => {
  const a = api({ 'GET /projects/demo/sources/logo/versions': VERSIONS })
  const user = userEvent.setup()
  renderSources()

  await user.click(await screen.findByRole('button', { name: 'logo · 공통' }))
  const toggle = screen.getByRole('button', { name: '버전 기록' })
  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  expect(a.find('GET', '/projects/demo/sources/logo/versions')).toHaveLength(0)

  await user.click(toggle)
  expect(toggle.getAttribute('aria-expanded')).toBe('true')
  const list = await screen.findByRole('list', { name: '버전 기록' })
  const items = within(list).getAllByRole('listitem')
  expect(items).toHaveLength(2)
  expect(items[0].textContent).toContain('v3')
  expect(items[0].textContent).toContain('3f9a…c21')
  expect(items[1].textContent).toContain('v2')
  // 사용자가 올린 SVG 를 앱 출처의 문서로 열지 않는다(리뷰 C1). 새 탭이 아니라 내려받기다.
  const link = within(items[0]).getByRole('link')
  expect(link.getAttribute('href')).toBe(`/api/v1/orgs/default/projects/demo/blobs/${VERSIONS[0].hash}`)
  expect(link.getAttribute('download')).toBe('logo-v3.svg')
  expect(link.getAttribute('target')).toBeNull()
})

test('delete slot asks confirmation', async () => {
  const a = api({ 'DELETE /projects/demo/sources/logo': { outputs: 1, queued: 0, unchanged: 0, failed: 1, removed: 0 } })
  const user = userEvent.setup()
  renderSources()

  await user.click(await screen.findByRole('button', { name: 'logo · 공통' }))
  await user.click(screen.getByRole('button', { name: '슬롯 삭제' }))
  let dialog = screen.getByRole('alertdialog', { name: '‘logo’ 슬롯을 삭제할까요?' })
  expect(dialog.textContent).toContain('logo')
  await user.click(within(dialog).getByRole('button', { name: '취소' }))
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(a.find('DELETE', '/projects/demo/sources/logo')).toHaveLength(0)

  await user.click(screen.getByRole('button', { name: '슬롯 삭제' }))
  dialog = screen.getByRole('alertdialog', { name: '‘logo’ 슬롯을 삭제할까요?' })
  await user.click(within(dialog).getByRole('button', { name: '삭제' }))
  await waitFor(() => expect(a.find('DELETE', '/projects/demo/sources/logo')).toHaveLength(1))
  expect(new Headers(a.find('DELETE', '/projects/demo/sources/logo')[0].init.headers).get('X-Mintage-Client')).toBe('web')
})

test('new slot uploads under a validated name', async () => {
  const a = api({ 'PUT /projects/demo/sources/icon': () => json({ ...source('icon', 'ko', 1), created: true }, 201) })
  const user = userEvent.setup()
  renderSources()
  await screen.findByRole('row', { name: /screen-home/ })

  await user.click(screen.getByRole('button', { name: '새 슬롯에 업로드' }))
  const dialog = screen.getByRole('dialog', { name: '새 슬롯에 업로드' })
  await user.type(within(dialog).getByLabelText('슬롯 이름'), '-bad')
  await user.selectOptions(within(dialog).getByLabelText('언어'), 'ko')
  const file = new File([new Uint8Array([1])], 'icon.png', { type: 'image/png' })
  await user.upload(fileInput(dialog), file)
  await user.click(within(dialog).getByRole('button', { name: '업로드' }))
  expect(within(dialog).getByRole('alert').textContent).toContain('영문이나 숫자로 시작')

  await user.clear(within(dialog).getByLabelText('슬롯 이름'))
  await user.type(within(dialog).getByLabelText('슬롯 이름'), 'icon')
  await user.click(within(dialog).getByRole('button', { name: '업로드' }))
  await waitFor(() => expect(a.find('PUT', '/projects/demo/sources/icon')).toHaveLength(1))
  expect(a.find('PUT', '/projects/demo/sources/icon')[0].search.get('locale')).toBe('ko')
  expect(a.find('PUT', '/projects/demo/sources/icon')[0].init.body).toBe(file)
})

test('sources lists slots the presets and templates need without a mapping', async () => {
  fakeApi({
    'GET /projects/demo/config': {
      version: 1,
      config: {
        locales: ['en'],
        defaultLocale: 'en',
        profiles: { fav: { preset: 'favicon' }, mark: { preset: 'logo' }, banner: { preset: 'github/readme-banner' } },
      },
    },
    'GET /projects/demo/sources': [],
    'GET /presets': PRESETS,
    'GET /templates/builtin/banner-basic': imageTemplate('hero'),
  })
  renderSources()

  const icon = await screen.findByRole('row', { name: /^icon/ })
  expect(within(within(icon).getByRole('rowheader')).getByText('없음')).toBeTruthy()
  expect(within(icon).getByText('fav')).toBeTruthy()
  expect(within(screen.getByRole('row', { name: /^logo/ })).getByText('mark')).toBeTruthy()
  expect(within(screen.getByRole('row', { name: /^hero/ })).getByText('banner')).toBeTruthy()
  // logo-dark 는 있으면 쓰는 자리라 「없음」으로 보이지 않는다.
  expect(screen.queryByRole('row', { name: /logo-dark/ })).toBeNull()
})

test('file picker is keyboard-reachable', async () => {
  api()
  const user = userEvent.setup()
  renderSources()
  await user.click(await screen.findByRole('button', { name: 'logo · 공통' }))

  const picker = screen.getByText(/눌러서 선택/).closest('button')!
  for (let i = 0; i < 50 && document.activeElement !== picker; i++) await user.tab()
  expect(document.activeElement).toBe(picker)
  // 단추는 감춘 파일 입력을 대신 누른다.
  const opened = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
  await user.keyboard('{Enter}')
  expect(opened.mock.contexts).toEqual([fileInput(screen.getByRole('complementary', { name: '선택한 원본' }))])
  opened.mockRestore()
})

test('sources counts slots of a template only a shot uses', async () => {
  const a = fakeApi({
    'GET /projects/demo/config': {
      version: 1,
      config: {
        locales: ['en'],
        defaultLocale: 'en',
        profiles: {
          appstore: { preset: 'appstore', template: 'project/frame', shots: [{ id: 'home' }, { id: 'promo', template: 'project/promo' }] },
        },
      },
    },
    'GET /projects/demo/sources': [],
    'GET /presets': PRESETS,
    'GET /projects/demo/templates/frame': imageTemplate('screen'),
    'GET /projects/demo/templates/promo': imageTemplate('badge'),
  })
  renderSources()
  expect(within(await screen.findByRole('row', { name: /^badge/ })).getByText('appstore')).toBeTruthy()
  expect(screen.getByRole('row', { name: /^screen/ })).toBeTruthy()
  expect(a.find('GET', '/projects/demo/templates/promo')).toHaveLength(1)
})
