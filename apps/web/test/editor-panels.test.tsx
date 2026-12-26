import { builtinPresets, type ConfigResponse, type PresetInfo, type ProjectConfig, type TemplateDoc } from '@mintage/core/light'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'

import { EditorPage } from '../src/editor/EditorPage.tsx'
import { PreviewPane } from '../src/editor/PreviewPane.tsx'
import { fakeApi, fileInput, isOff, json, withUi, type Call } from './fake-api.tsx'

const createObjectURL = vi.fn(() => 'blob:preview')
beforeEach(() => {
  URL.createObjectURL = createObjectURL
  URL.revokeObjectURL = vi.fn()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const PRESETS: PresetInfo[] = builtinPresets.list().map((p) => ({ ...p, builtin: true, usedBy: [] }))

function configOf(over: Partial<ProjectConfig['profiles'][string]> = {}): ConfigResponse {
  return {
    version: 7,
    config: {
      locales: ['ko', 'en'],
      defaultLocale: 'ko',
      profiles: {
        appstore: {
          preset: 'appstore',
          devices: ['iphone-6.9'],
          template: 'project/frame',
          vars: { title: { ko: '공유', en: 'Shared' } },
          shots: [{ id: 'home' }, { id: 'list' }],
          ...over,
        },
      },
    },
  }
}

const FRAME: TemplateDoc = {
  size: [1320, 2868],
  layers: [
    { type: 'rect', fill: '#0F172A', name: '배경' },
    { type: 'device-frame', slot: 'screen', x: 200, y: 600, h: 2000 },
    { type: 'text', var: 'title', x: 80, y: 120, w: 1000, font: 'Pretendard', size: 96 },
  ],
}

const withEtag = (body: unknown, version: number) =>
  new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json', ETag: `"v${version}"` } })

const SAVED = { version: 8, outputs: 0, queued: 0, unchanged: 0, failed: 0, removed: 0 }

function api(opts: { config?: ConfigResponse; extra?: Record<string, unknown> } = {}) {
  const config = opts.config ?? configOf()
  return fakeApi({
    'GET /projects/demo/config': () => withEtag(config, config.version),
    'GET /presets': PRESETS,
    'GET /projects/demo/templates/frame': () => withEtag(FRAME, 3),
    'GET /fonts': [{ name: 'Pretendard', weight: 400, style: 'normal', hash: null, builtin: true }],
    'GET /projects/demo/sources': [],
    'GET /projects/demo/assets': [],
    'POST /projects/demo/render': () => new Response(new Uint8Array([1]), { headers: { 'content-type': 'image/png' } }),
    'PUT /projects/demo/config': SAVED,
    'PUT /projects/demo/templates/frame': SAVED,
    ...opts.extra,
  })
}

const body = (call: Call) => JSON.parse(String(call.init.body)) as unknown

function renderEditor(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter(withUi([{ path: '/p/:p/templates/:name/edit', element: <EditorPage builtin={false} /> }]), {
    initialEntries: [path],
  })
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return router
}

async function pickLayer(user: ReturnType<typeof userEvent.setup>, name: RegExp) {
  const layers = await screen.findByRole('region', { name: '레이어' })
  await user.click(within(layers).getByRole('button', { name }))
}

const props = () => screen.getByRole('region', { name: '속성' })
/** 「이 장의 캡처 업로드」 버튼이 대신 누르는 파일 입력. */
const captureInput = () => {
  expect(within(props()).getByRole('button', { name: '이 장의 캡처 업로드' })).toBeTruthy()
  return fileInput(props())
}
/** 레이어 목록의 줄(고르기 버튼), 위가 앞. */
const rows = () =>
  within(screen.getByRole('list', { name: '레이어 순서' }))
    .getAllByRole('button', { pressed: undefined })
    .filter((b) => b.hasAttribute('aria-pressed'))

test('text edit writes only current shot and locale', async () => {
  const a = api()
  const user = userEvent.setup()
  renderEditor('/p/demo/templates/frame/edit?profile=appstore&shot=home&locale=en')
  await pickLayer(user, /title/)
  const text = within(props()).getByLabelText('문구') as HTMLTextAreaElement
  expect(text.value).toBe('Shared')
  await user.clear(text)
  await user.type(text, 'Hi')
  await user.tab()

  // 문구만 바뀌었으니 템플릿은 보내지 않고 확인도 묻지 않는다.
  await user.click(screen.getByRole('button', { name: '저장' }))
  await waitFor(() => expect(a.find('PUT', '/projects/demo/config')).toHaveLength(1))
  const profile = (body(a.find('PUT', '/projects/demo/config')[0]!) as ProjectConfig).profiles.appstore!
  expect(profile.vars).toEqual({ title: { ko: '공유', en: 'Shared' } })
  expect(profile.shots).toEqual([{ id: 'home', vars: { title: { ko: '공유', en: 'Hi' } } }, { id: 'list' }])
  expect(a.find('PUT', '/projects/demo/templates/frame')).toHaveLength(0)
})

test('typed text applies without leaving the field', async () => {
  // 입력하고 바로 저장을 눌러도 한 번에 저장되고, 입력 한 번은 되돌리기 한 단계다.
  const a = api()
  const user = userEvent.setup()
  renderEditor('/p/demo/templates/frame/edit?profile=appstore&shot=home&locale=en')
  await pickLayer(user, /title/)
  const text = within(props()).getByLabelText('문구') as HTMLTextAreaElement
  await user.clear(text)
  await user.type(text, 'Hi')
  expect(document.activeElement).toBe(text)
  expect(within(screen.getByRole('region', { name: '캔버스' })).getByText('Hi')).toBeTruthy()

  await user.click(screen.getByRole('button', { name: '실행 취소' }))
  expect((within(props()).getByLabelText('문구') as HTMLTextAreaElement).value).toBe('Shared')
  await user.click(screen.getByRole('button', { name: '다시 실행' }))
  expect((within(props()).getByLabelText('문구') as HTMLTextAreaElement).value).toBe('Hi')

  await user.click(within(props()).getByLabelText('문구'))
  await user.type(within(props()).getByLabelText('문구'), '!')
  await user.click(screen.getByRole('button', { name: '저장' }))
  await waitFor(() => expect(a.find('PUT', '/projects/demo/config')).toHaveLength(1))
  const profile = (body(a.find('PUT', '/projects/demo/config')[0]!) as ProjectConfig).profiles.appstore!
  expect(profile.shots![0]).toEqual({ id: 'home', vars: { title: { ko: '공유', en: 'Hi!' } } })
})

test('save commits the property field being edited', async () => {
  // X 와 색은 칸을 떠날 때 반영한다. 입력하고 바로 저장을 한 번 눌러도 그 값이 저장돼야 한다.
  const a = api()
  const user = userEvent.setup()
  renderEditor('/p/demo/templates/frame/edit?profile=appstore&shot=home&locale=ko')
  await pickLayer(user, /배경/)
  const color = within(props()).getByLabelText('색상')
  await user.clear(color)
  await user.type(color, '#112233')
  // 실제 브라우저는 꺼진 버튼의 클릭을 버린다 — 입력 중에도 저장은 켜져 있어야 하고, 칸을 떠나지 않은 채 눌러도 반영해야 한다.
  expect(isOff(screen.getByRole('button', { name: '저장' }))).toBe(false)
  // 「저장하지 않은 변경」 도 입력 중에 이미 보인다 — 누르는 사이에 나타나면 툴바가 줄바꿈돼 버튼이 mouseup 전에 자리를 옮긴다.
  expect(screen.getByText('저장하지 않은 변경')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '저장' }))
  await user.click(await screen.findByRole('button', { name: '저장' }))
  await waitFor(() => expect(a.find('PUT', '/projects/demo/templates/frame')).toHaveLength(1))
  expect((body(a.find('PUT', '/projects/demo/templates/frame')[0]!) as TemplateDoc).layers[0]).toMatchObject({ fill: '#112233' })

  await pickLayer(user, /title/)
  const x = within(props()).getByLabelText('X')
  await user.clear(x)
  await user.type(x, '333')
  fireEvent.click(screen.getByRole('button', { name: '저장' }))
  await user.click(await screen.findByRole('button', { name: '저장' }))
  await waitFor(() => expect(a.find('PUT', '/projects/demo/templates/frame')).toHaveLength(2))
  expect((body(a.find('PUT', '/projects/demo/templates/frame')[1]!) as TemplateDoc).layers[2]).toMatchObject({ x: 333 })
})

test('switching combo keeps the property value being typed', async () => {
  api()
  const user = userEvent.setup()
  renderEditor('/p/demo/templates/frame/edit?profile=appstore&shot=home&locale=ko')
  await pickLayer(user, /title/)
  const x = within(props()).getByLabelText('X')
  await user.clear(x)
  await user.type(x, '444')
  const bar = screen.getByRole('toolbar', { name: '편집기 도구' })
  fireEvent.change(within(bar).getByLabelText('장'), { target: { value: 'list' } })
  await waitFor(() => expect((within(bar).getByLabelText('장') as HTMLSelectElement).value).toBe('list'))
  expect((within(props()).getByLabelText('X') as HTMLInputElement).value).toBe('444')
  expect(screen.getByText('저장하지 않은 변경')).toBeTruthy()
})

test('text field says when this locale has no text', async () => {
  api({ config: configOf({ vars: { title: { ko: '공유' } } }) })
  const user = userEvent.setup()
  renderEditor('/p/demo/templates/frame/edit?profile=appstore&shot=home&locale=en')
  await pickLayer(user, /title/)
  expect((within(props()).getByLabelText('문구') as HTMLTextAreaElement).value).toBe('')
  expect(within(props()).getByText('이 언어의 문구가 없습니다')).toBeTruthy()
})

test('shared text shows which shots share it', async () => {
  api({ config: configOf({ shots: [{ id: 'home' }, { id: 'list' }, { id: 'own', vars: { title: { ko: '따로', en: 'Own' } } }] }) })
  const user = userEvent.setup()
  renderEditor('/p/demo/templates/frame/edit?profile=appstore&shot=home&locale=ko')
  await pickLayer(user, /title/)
  expect(within(props()).getByText('같은 문구를 사용하는 장: list')).toBeTruthy()

  // 고치면 이 장만 갈라진다.
  const text = within(props()).getByLabelText('문구')
  await user.type(text, '!')
  await user.tab()
  expect(within(props()).queryByText(/같은 문구를 사용하는 장/)).toBeNull()
  expect(within(props()).getByText(/에만 적용됩니다/)).toBeTruthy()
})

async function saveTemplate(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: '저장' }))
  const dialog = await screen.findByRole('dialog', { name: '템플릿을 저장할까요?' })
  await user.click(within(dialog).getByRole('button', { name: '저장' }))
}

test('gradient editor updates fill', async () => {
  const a = api()
  const user = userEvent.setup()
  renderEditor('/p/demo/templates/frame/edit?profile=appstore&shot=home')
  await pickLayer(user, /배경/)
  await user.selectOptions(within(props()).getByLabelText('채우기'), 'linear')
  const angle = within(props()).getByLabelText('각도')
  await user.clear(angle)
  await user.type(angle, '90')
  await user.tab()
  const color2 = within(props()).getByLabelText('중지점 2 색상')
  await user.clear(color2)
  await user.type(color2, '#22C55E')
  await user.tab()
  await user.click(within(props()).getByRole('button', { name: '중지점 추가' }))

  await saveTemplate(user)
  await waitFor(() => expect(a.find('PUT', '/projects/demo/templates/frame')).toHaveLength(1))
  const doc = body(a.find('PUT', '/projects/demo/templates/frame')[0]!) as TemplateDoc
  expect(doc.layers[0]).toEqual({
    type: 'rect',
    name: '배경',
    fill: {
      type: 'linear',
      angle: 90,
      stops: [
        { offset: 0, color: '#0F172A' },
        { offset: 0.5, color: '#22C55E' },
        { offset: 1, color: '#22C55E' },
      ],
    },
  })
})

test('dropping a file uploads asset and adds layer', async () => {
  const hash = 'd'.repeat(64)
  const a = api({
    extra: {
      'PUT /projects/demo/assets': () =>
        json({ hash, contentType: 'image/png', size: 3, createdAt: '2026-12-04T00:00:00Z', usedBy: [] }, 201),
    },
  })
  renderEditor('/p/demo/templates/frame/edit?profile=appstore&shot=home')
  const canvas = await screen.findByRole('region', { name: '캔버스' })
  const file = new File([new Uint8Array([1, 2, 3])], 'badge.png', { type: 'image/png' })
  fireEvent.drop(canvas, { dataTransfer: { files: [file], types: ['Files'] }, clientX: 0, clientY: 0 })

  await waitFor(() => expect(a.find('PUT', '/projects/demo/assets')).toHaveLength(1))
  expect(a.find('PUT', '/projects/demo/assets')[0]!.init.body).toBe(file)
  await waitFor(() => expect(document.querySelector(`img[src$="/blobs/${hash}"]`)).toBeTruthy())
  // 새 레이어는 맨 앞(목록 맨 위)에 고른 채로 들어간다.
  await waitFor(() => expect(rows()[0]!.textContent).toBe('이미지 · badge.png'))
  expect(rows()[0]!.getAttribute('aria-pressed')).toBe('true')
})

test('upload capture maps slot to shot and uploads locale version', async () => {
  const a = api({
    extra: { 'PUT /projects/demo/sources/screen-home': { slot: 'screen-home', locale: 'en', version: 1, changed: true } },
  })
  const user = userEvent.setup()
  renderEditor('/p/demo/templates/frame/edit?profile=appstore&shot=home&locale=en')
  await pickLayer(user, /screen/)
  const file = new File([new Uint8Array([9])], 'home.png', { type: 'image/png' })
  await user.upload(captureInput(), file)

  await waitFor(() => expect(a.find('PUT', '/projects/demo/sources/screen-home')).toHaveLength(1))
  const put = a.find('PUT', '/projects/demo/sources/screen-home')[0]!
  expect(put.search.get('locale')).toBe('en')
  expect(put.init.body).toBe(file)

  // 매핑은 설정 변경이라 저장에 함께 간다.
  await user.click(screen.getByRole('button', { name: '저장' }))
  await waitFor(() => expect(a.find('PUT', '/projects/demo/config')).toHaveLength(1))
  const shots = (body(a.find('PUT', '/projects/demo/config')[0]!) as ProjectConfig).profiles.appstore!.shots
  expect(shots).toEqual([{ id: 'home', sources: { screen: 'screen-home' } }, { id: 'list' }])
})

test('preview carries the unsaved capture mapping', async () => {
  const a = api({
    extra: { 'PUT /projects/demo/sources/screen-home': { slot: 'screen-home', locale: 'en', version: 1, changed: true } },
  })
  const user = userEvent.setup()
  renderEditor('/p/demo/templates/frame/edit?profile=appstore&shot=home&locale=en')
  await pickLayer(user, /screen/)
  await user.upload(captureInput(), new File([new Uint8Array([9])], 'home.png', { type: 'image/png' }))
  await waitFor(() => expect(a.find('PUT', '/projects/demo/sources/screen-home')).toHaveLength(1))

  // 매핑은 아직 저장하지 않았지만 미리보기는 그 매핑으로 그려 달라고 한다.
  const carried = () =>
    a.find('POST', '/projects/demo/render').filter((c) => {
      const sent = body(c) as { sources?: Record<string, string> }
      return sent.sources?.screen === 'screen-home'
    })
  await waitFor(() => expect(carried().length).toBeGreaterThan(0), { timeout: 2000 })
  expect(a.find('PUT', '/projects/demo/config')).toHaveLength(0)
  expect(body(carried().at(-1)!)).toMatchObject({ profile: 'appstore', shot: 'home', locale: 'en', sources: { screen: 'screen-home' } })
})

test('missing panel jumps to combo', async () => {
  api({
    config: configOf({ shots: [{ id: 'home' }, { id: 'list', vars: { title: { ko: '목록' } } }] }),
    extra: {
      'GET /projects/demo/sources': [
        { slot: 'screen', locale: '*', hash: 'a'.repeat(64), version: 1, contentType: 'image/png', updatedAt: '' },
      ],
    },
  })
  const user = userEvent.setup()
  const router = renderEditor('/p/demo/templates/frame/edit?profile=appstore&shot=home&locale=ko')
  const panel = await screen.findByRole('region', { name: '누락된 항목' })
  const item = await within(panel).findByRole('button', { name: /list · en/ })
  expect(item.textContent).toContain('title')
  await user.click(item)

  const bar = screen.getByRole('toolbar', { name: '편집기 도구' })
  expect((within(bar).getByLabelText('장') as HTMLSelectElement).value).toBe('list')
  expect((within(bar).getByLabelText('언어') as HTMLSelectElement).value).toBe('en')
  expect(router.state.location.search).toContain('shot=list')
  // 그 문구 입력에 포커스가 간다.
  await waitFor(() => expect(document.activeElement).toBe(within(props()).getByLabelText('문구')))
})

test('missing var no layer uses links to config page', async () => {
  // subtitle 은 선언만 있고 레이어가 쓰지 않는다 — 편집기에 그 칸이 없으니 설정 화면으로 보낸다.
  api({
    config: configOf({ vars: { title: { ko: '공유', en: 'Shared' }, subtitle: { ko: '부제' } } }),
    extra: {
      'GET /projects/demo/sources': [
        { slot: 'screen', locale: '*', hash: 'a'.repeat(64), version: 1, contentType: 'image/png', updatedAt: '' },
      ],
    },
  })
  renderEditor('/p/demo/templates/frame/edit?profile=appstore&shot=home&locale=ko')
  const panel = await screen.findByRole('region', { name: '누락된 항목' })
  const links = await within(panel).findAllByRole('link', { name: /설정에서 입력/ })
  expect(links.length).toBeGreaterThan(0)
  expect(links[0]!.getAttribute('href')).toBe('/p/demo/config')
  expect(links[0]!.textContent).toContain('subtitle')
})

test('missing color var links to config page', async () => {
  // bg 는 색 자리({{bg}})에만 쓰인다 — 글자 레이어가 없어 편집기에서 채울 칸이 없으니 설정 화면으로 보낸다.
  const doc: TemplateDoc = { ...FRAME, layers: [{ type: 'rect', fill: '{{bg}}', name: '배경' }, ...FRAME.layers.slice(1)] }
  api({
    extra: {
      'GET /projects/demo/templates/frame': () => withEtag(doc, 3),
      'GET /projects/demo/sources': [
        { slot: 'screen', locale: '*', hash: 'a'.repeat(64), version: 1, contentType: 'image/png', updatedAt: '' },
      ],
    },
  })
  renderEditor('/p/demo/templates/frame/edit?profile=appstore&shot=home&locale=ko')
  const panel = await screen.findByRole('region', { name: '누락된 항목' })
  const links = await within(panel).findAllByRole('link', { name: /설정에서 입력/ })
  expect(links[0]!.getAttribute('href')).toBe('/p/demo/config')
  expect(links[0]!.textContent).toContain('bg')
})

test('asset image switched to a slot gets a slot name the template does not use yet', async () => {
  // 이미 image 자리가 있다 — 고정 이름이면 이 그림이 조용히 그 캡처에 묶인다.
  const doc: TemplateDoc = {
    ...FRAME,
    layers: [
      ...FRAME.layers,
      { type: 'image', slot: 'image', x: 0, y: 0, w: 100, h: 100, name: '캡처' },
      { type: 'image', asset: 'b'.repeat(64), x: 0, y: 200, w: 100, h: 100, name: '로고' },
    ],
  }
  const a = api({ extra: { 'GET /projects/demo/templates/frame': () => withEtag(doc, 3) } })
  const user = userEvent.setup()
  renderEditor('/p/demo/templates/frame/edit?profile=appstore&shot=home')
  await pickLayer(user, /로고/)
  await user.selectOptions(within(props()).getByLabelText('이미지'), 'slot')
  expect((within(props()).getByLabelText('슬롯') as HTMLInputElement).value).toBe('image2')

  await saveTemplate(user)
  await waitFor(() => expect(a.find('PUT', '/projects/demo/templates/frame')).toHaveLength(1))
  const saved = body(a.find('PUT', '/projects/demo/templates/frame')[0]!) as TemplateDoc
  expect(saved.layers.at(-1)).toMatchObject({ type: 'image', slot: 'image2' })
  expect(saved.layers.at(-1)).not.toHaveProperty('asset')
})

test('save confirm lists users and missing count', async () => {
  const a = api({ config: configOf({ shots: [{ id: 'home' }, { id: 'list', vars: { title: { ko: '목록' } } }] }) })
  const user = userEvent.setup()
  renderEditor('/p/demo/templates/frame/edit?profile=appstore&shot=home')
  await pickLayer(user, /배경/)
  await user.click(within(screen.getByRole('region', { name: '레이어' })).getByRole('button', { name: '삭제' }))
  await user.click(screen.getByRole('button', { name: '저장' }))

  const dialog = await screen.findByRole('dialog', { name: '템플릿을 저장할까요?' })
  expect(dialog.textContent).toContain('appstore(home, list)')
  // 원본 screen 은 아무 판도 없어 두 장·두 언어가 모두 비고, list 의 en 은 문구도 빈다.
  expect(within(dialog).getByText('누락된 항목 4개')).toBeTruthy()
  expect(a.find('PUT', '/projects/demo/templates/frame')).toHaveLength(0)

  await user.click(within(dialog).getByRole('button', { name: '취소' }))
  expect(a.find('PUT', '/projects/demo/templates/frame')).toHaveLength(0)
  await saveTemplate(user)
  await waitFor(() => expect(a.find('PUT', '/projects/demo/templates/frame')).toHaveLength(1))
})

test('reorder by buttons is keyboard reachable', async () => {
  api()
  const user = userEvent.setup()
  renderEditor('/p/demo/templates/frame/edit?profile=appstore&shot=home')
  await pickLayer(user, /배경/)
  const layers = screen.getByRole('region', { name: '레이어' })
  expect(isOff(within(layers).getByRole('button', { name: '뒤로' }))).toBe(true)
  const forward = within(layers).getByRole('button', { name: '앞으로' })
  forward.focus()
  await user.keyboard('{Enter}')
  // 위가 앞: 배경이 한 칸 올라가 screen 위에 선다. 고른 것은 배경 그대로다.
  const names = () => rows().map((b) => b.textContent)
  await waitFor(() => expect(names()).toEqual(['텍스트 · title', '사각형 · 배경', '기기 프레임 · screen']))
  expect(rows().find((b) => b.getAttribute('aria-pressed') === 'true')?.textContent).toBe('사각형 · 배경')
  await user.keyboard(' ')
  expect(names()).toEqual(['사각형 · 배경', '텍스트 · title', '기기 프레임 · screen'])
})

test('opening the rename field alone is not an unsaved change', async () => {
  api()
  const user = userEvent.setup()
  renderEditor('/p/demo/templates/frame/edit?profile=appstore&shot=home')
  await pickLayer(user, /title/)
  const layers = screen.getByRole('region', { name: '레이어' })
  const save = screen.getByRole('button', { name: '저장' })
  expect(isOff(save)).toBe(true)
  await user.click(within(layers).getByRole('button', { name: '이름 바꾸기' }))
  const name = within(layers).getByLabelText('레이어 이름')
  expect(isOff(save)).toBe(true)
  await user.type(name, 'x')
  expect(isOff(save)).toBe(false)
  await user.type(name, '{Backspace}')
  expect(isOff(save)).toBe(true)
})

test.each(['{Enter}', '{Escape}'])('%s in the rename field returns focus to the layer row', async (key) => {
  api()
  const user = userEvent.setup()
  renderEditor('/p/demo/templates/frame/edit?profile=appstore&shot=home')
  await pickLayer(user, /title/)
  const layers = screen.getByRole('region', { name: '레이어' })
  await user.click(within(layers).getByRole('button', { name: '이름 바꾸기' }))
  await user.type(within(layers).getByLabelText('레이어 이름'), `제목${key}`)
  const row = within(layers).getByRole('button', { name: key === '{Enter}' ? /제목/ : /title/ })
  expect(document.activeElement).toBe(row)
  expect(row.getAttribute('aria-pressed')).toBe('true')
})

test('leaving the rename field by a click keeps focus where the click went', async () => {
  api()
  const user = userEvent.setup()
  renderEditor('/p/demo/templates/frame/edit?profile=appstore&shot=home')
  await pickLayer(user, /title/)
  const layers = screen.getByRole('region', { name: '레이어' })
  await user.click(within(layers).getByRole('button', { name: '이름 바꾸기' }))
  await user.type(within(layers).getByLabelText('레이어 이름'), '제목')
  const x = screen.getByLabelText('X')
  await user.click(x)
  expect(within(layers).getByRole('button', { name: /제목/ })).toBeTruthy()
  expect(document.activeElement).toBe(x)
})

test('layer list renames, locks, duplicates and adds layers', async () => {
  const a = api()
  const user = userEvent.setup()
  renderEditor('/p/demo/templates/frame/edit?profile=appstore&shot=home')
  await pickLayer(user, /title/)
  const layers = screen.getByRole('region', { name: '레이어' })
  await user.click(within(layers).getByRole('button', { name: '이름 바꾸기' }))
  const name = within(layers).getByLabelText('레이어 이름')
  await user.type(name, '제목{Enter}')
  await user.click(within(layers).getByRole('button', { name: '잠금' }))
  await user.click(within(layers).getByRole('button', { name: '복제' }))
  await user.click(within(layers).getByRole('button', { name: '사각형' }))

  await saveTemplate(user)
  await waitFor(() => expect(a.find('PUT', '/projects/demo/templates/frame')).toHaveLength(1))
  const doc = body(a.find('PUT', '/projects/demo/templates/frame')[0]!) as TemplateDoc
  expect(doc.layers.map((l) => [l.type, l.name, l.locked])).toEqual([
    ['rect', '배경', undefined],
    ['device-frame', undefined, undefined],
    ['text', '제목', true],
    ['text', '제목', true],
    ['rect', undefined, undefined],
  ])
})

// PreviewPane 만 따로 그린다 — 타이머를 앞당겨 0.5초 대기와 취소를 본다.
function renderPreview(template: TemplateDoc) {
  const client = new QueryClient()
  const combo = { profile: 'appstore', shot: 'home', locale: 'ko', device: 'iphone-6.9' }
  const ui = (doc: TemplateDoc) => (
    <QueryClientProvider client={client}>
      <PreviewPane project="demo" template={doc} combo={combo} vars={{ title: '안녕' }} />
    </QueryClientProvider>
  )
  const view = render(ui(template))
  return (doc: TemplateDoc) => view.rerender(ui(doc))
}

test('preview debounces and aborts previous', async () => {
  vi.useFakeTimers()
  const a = fakeApi({ 'POST /projects/demo/render': () => new Promise<Response>(() => {}) })
  const doc = (n: number): TemplateDoc => ({ size: [1320, 2868], layers: [{ type: 'rect', fill: '#000', x: n }] })
  const rerender = renderPreview(doc(1))
  act(() => vi.advanceTimersByTime(400))
  rerender(doc(2))
  act(() => vi.advanceTimersByTime(400))
  // 마지막 변경에서 0.5초가 지나지 않았다.
  expect(a.find('POST', '/projects/demo/render')).toHaveLength(0)
  act(() => vi.advanceTimersByTime(100))
  expect(a.find('POST', '/projects/demo/render')).toHaveLength(1)
  const first = a.find('POST', '/projects/demo/render')[0]!
  expect(body(first)).toEqual({
    template: doc(2),
    profile: 'appstore',
    shot: 'home',
    locale: 'ko',
    device: 'iphone-6.9',
    vars: { title: '안녕' },
  })
  expect(screen.getByText('생성 중…')).toBeTruthy()

  rerender(doc(3))
  act(() => vi.advanceTimersByTime(500))
  expect(a.find('POST', '/projects/demo/render')).toHaveLength(2)
  expect(first.init.signal?.aborted).toBe(true)
  expect(a.find('POST', '/projects/demo/render')[1]!.init.signal?.aborted).toBe(false)
})

test('preview shows missing inputs from header', async () => {
  fakeApi({
    'POST /projects/demo/render': () =>
      new Response(new Uint8Array([1]), {
        headers: { 'content-type': 'image/png', 'x-mintage-missing': `slot:screen,var:${encodeURIComponent('배지,새')}` },
      }),
  })
  renderPreview({ size: [1320, 2868], layers: [] })
  const img = await screen.findByRole('img', { name: '미리보기' }, { timeout: 2000 })
  expect(img.getAttribute('src')).toBe('blob:preview')
  expect(screen.getByText('누락된 원본: screen')).toBeTruthy()
  expect(screen.getByText('누락된 문구: 배지,새')).toBeTruthy()
})

test('preview shows why rendering failed', async () => {
  fakeApi({
    'POST /projects/demo/render': () => json({ error: { code: 'missing_glyph', message: 'Pretendard 에 없는 글자: 你' } }, 422),
  })
  renderPreview({ size: [1320, 2868], layers: [] })
  expect(await screen.findByText('미리보기를 만들지 못했습니다. Pretendard 에 없는 글자: 你', {}, { timeout: 2000 })).toBeTruthy()
})
