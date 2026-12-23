import { builtinPresets, type ConfigResponse, type PresetInfo, type TemplateDoc } from '@mintage/core/light'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'

import { EditorPage } from '../src/editor/EditorPage.tsx'
import { fakeApi, isOff, json, withUi, type Call } from './fake-api.tsx'

afterEach(() => vi.unstubAllGlobals())

const PRESETS: PresetInfo[] = builtinPresets.list().map((p) => ({ ...p, builtin: true, usedBy: [] }))

const CONFIG: ConfigResponse = {
  version: 7,
  config: {
    locales: ['ko', 'en'],
    defaultLocale: 'ko',
    profiles: {
      appstore: {
        preset: 'appstore',
        devices: ['iphone-6.9'],
        vars: { title: { ko: '공유', en: 'Shared' } },
        shots: [{ id: 'home', template: 'project/frame' }, { id: 'list' }],
      },
    },
  },
}

const FRAME: TemplateDoc = {
  size: [1320, 2868],
  layers: [
    { type: 'rect', fill: '#0F172A', name: '배경' },
    { type: 'text', var: 'title', x: 80, y: 120, font: 'Pretendard', size: 96 },
  ],
}

const BUILTIN: TemplateDoc = { size: [1320, 2868], layers: [{ type: 'device-frame', slot: 'screen', x: 100, y: 400, h: 2200 }] }

const withEtag = (body: unknown, version: number) =>
  new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json', ETag: `"v${version}"` } })

function api(extra: Record<string, unknown> = {}) {
  return fakeApi({
    'GET /projects/demo/config': () => withEtag(CONFIG, CONFIG.version),
    'GET /presets': PRESETS,
    'GET /projects/demo/templates/frame': () => withEtag(FRAME, 3),
    'GET /templates/builtin/appstore-frame': BUILTIN,
    'GET /fonts': [],
    'GET /projects/demo/sources': [],
    ...extra,
  })
}

const header = (call: Call, name: string) => new Headers(call.init.headers).get(name)
const body = (call: Call) => JSON.parse(String(call.init.body)) as unknown

function renderEditor(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter(
    withUi([
      { path: '/p/:p/templates/:name/edit', element: <EditorPage builtin={false} /> },
      { path: '/p/:p/templates/builtin/:name/edit', element: <EditorPage builtin /> },
      { path: '/p/:p/templates', element: <p>템플릿 목록</p> },
    ]),
    { initialEntries: [path] },
  )
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return router
}

/** 템플릿이 바뀌면 저장은 쓰는 곳·비어 있는 조합을 보여 주고 확인을 받는다. */
async function saveConfirmed(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: '저장' }))
  const dialog = await screen.findByRole('dialog', { name: '템플릿을 저장할까요?' })
  await user.click(within(dialog).getByRole('button', { name: '저장하기' }))
}

async function deleteFirstLayer(user: ReturnType<typeof userEvent.setup>) {
  const layers = await screen.findByRole('region', { name: '레이어' })
  await user.click(within(layers).getByRole('button', { name: /배경/ }))
  await user.click(within(layers).getByRole('button', { name: '고른 레이어 삭제' }))
}

test('editor opens on the combo from the url and lists users', async () => {
  api()
  renderEditor('/p/demo/templates/frame/edit?profile=appstore&shot=home&locale=en')
  const bar = await screen.findByRole('toolbar', { name: '편집기 도구' })
  expect(within(bar).getByText('project/frame')).toBeTruthy()
  expect((within(bar).getByLabelText('프로필') as HTMLSelectElement).value).toBe('appstore')
  expect((within(bar).getByLabelText('장') as HTMLSelectElement).value).toBe('home')
  expect((within(bar).getByLabelText('언어') as HTMLSelectElement).value).toBe('en')
  // 기기는 URL 에 없으면 프로필의 첫 기기다.
  expect((within(bar).getByLabelText('기기') as HTMLSelectElement).value).toBe('iphone-6.9')
  // 장 목록은 이 템플릿을 쓰는 장만.
  expect(
    within(within(bar).getByLabelText('장'))
      .getAllByRole('option')
      .map((o) => o.textContent),
  ).toEqual(['home'])
  expect(screen.getByText('이 템플릿을 쓰는 곳: appstore(home)')).toBeTruthy()
  expect(within(bar).queryByText('저장 안 된 변경')).toBeNull()
})

test('leaving with unsaved changes asks', async () => {
  api()
  const user = userEvent.setup()
  const router = renderEditor('/p/demo/templates/frame/edit?profile=appstore&shot=home')
  await deleteFirstLayer(user)
  expect(screen.getByText('저장 안 된 변경')).toBeTruthy()

  // 조합(검색어)만 바꾸는 것은 떠나는 것이 아니다.
  await user.selectOptions(screen.getByLabelText('언어'), 'en')
  expect(screen.queryByRole('alertdialog')).toBeNull()

  await user.click(screen.getByRole('link', { name: '템플릿' }))
  const dialog = await screen.findByRole('alertdialog', { name: '저장하지 않은 변경이 있어요' })
  await user.click(within(dialog).getByRole('button', { name: '머무르기' }))
  expect(router.state.location.pathname).toBe('/p/demo/templates/frame/edit')
  expect(screen.getByText('저장 안 된 변경')).toBeTruthy()

  await user.click(screen.getByRole('link', { name: '템플릿' }))
  await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: '떠나기' }))
  expect(await screen.findByText('템플릿 목록')).toBeTruthy()
})

test('keys pressed in the leave dialog do not edit the layers behind it', async () => {
  api()
  const user = userEvent.setup()
  renderEditor('/p/demo/templates/frame/edit?profile=appstore&shot=home')
  await deleteFirstLayer(user)
  const layers = () =>
    within(screen.getByRole('list', { name: '레이어 순서', hidden: true })).getAllByRole('listitem', { hidden: true }).length
  await user.click(within(screen.getByRole('list', { name: '레이어 순서' })).getAllByRole('button')[0]!)
  const before = layers()
  await user.click(screen.getByRole('link', { name: '템플릿' }))
  await screen.findByRole('alertdialog')
  await user.keyboard('{Backspace}')
  expect(layers()).toBe(before)
})

test('closing the tab with unsaved changes asks', async () => {
  api()
  const user = userEvent.setup()
  renderEditor('/p/demo/templates/frame/edit?profile=appstore&shot=home')
  await screen.findByRole('region', { name: '레이어' })
  const clean = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(clean)
  expect(clean.defaultPrevented).toBe(false)

  await deleteFirstLayer(user)
  const dirty = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(dirty)
  expect(dirty.defaultPrevented).toBe(true)
})

test('template 412 keeps edits and offers compare', async () => {
  const server: TemplateDoc = { size: [1320, 2868], layers: [] }
  let serverVersion = 3
  const a = api({
    'GET /projects/demo/templates/frame': () => withEtag(serverVersion === 3 ? FRAME : server, serverVersion),
    'PUT /projects/demo/templates/frame': () => {
      serverVersion = 5
      return json({ error: { code: 'version_conflict', message: '템플릿 판이 다르다' }, version: 5 }, 412)
    },
  })
  const user = userEvent.setup()
  renderEditor('/p/demo/templates/frame/edit?profile=appstore&shot=home')
  await deleteFirstLayer(user)
  await saveConfirmed(user)

  const alert = await screen.findByRole('alert', { name: '템플릿 판 충돌' })
  expect(alert.textContent).toContain('v5')
  // 편집은 그대로 남는다.
  expect(screen.getByText('저장 안 된 변경')).toBeTruthy()
  expect(within(screen.getByRole('region', { name: '레이어' })).queryByRole('button', { name: /배경/ })).toBeNull()
  expect(screen.getByRole('status').textContent).toContain('템플릿: 판 충돌')

  await user.click(within(alert).getByRole('button', { name: '비교하기' }))
  const compare = await screen.findByRole('region', { name: '템플릿 판 비교' })
  expect(within(compare).getByText('서버 v5')).toBeTruthy()
  expect(within(compare).getByText('내 문서')).toBeTruthy()

  // 내 것으로 계속하면 다음 저장은 서버 판을 If-Match 로 보낸다.
  a.calls.length = 0
  await user.click(within(compare).getByRole('button', { name: '내 것으로 계속' }))
  expect(screen.queryByRole('alert', { name: '템플릿 판 충돌' })).toBeNull()
  await saveConfirmed(user)
  await waitFor(() => expect(a.find('PUT', '/projects/demo/templates/frame')).toHaveLength(1))
  expect(header(a.find('PUT', '/projects/demo/templates/frame')[0]!, 'If-Match')).toBe('"v5"')
})

test('builtin template asks to duplicate and switches the shot template', async () => {
  const a = api({
    'PUT /projects/demo/templates/frame-list': () => json({ version: 1, outputs: 0, queued: 0, unchanged: 0, failed: 0, removed: 0 }, 201),
    'GET /projects/demo/templates/frame-list': () => withEtag(BUILTIN, 1),
    'PUT /projects/demo/config': { version: 8, outputs: 2, queued: 1, unchanged: 1, failed: 0, removed: 0 },
  })
  const user = userEvent.setup()
  const router = renderEditor('/p/demo/templates/builtin/appstore-frame/edit?profile=appstore&shot=list&locale=ko')

  const dialog = await screen.findByRole('dialog', { name: '복제해서 편집할까요?' })
  expect(dialog.textContent).toContain('appstore 의 list 장')
  const nameInput = within(dialog).getByLabelText('새 템플릿 이름')
  await user.clear(nameInput)
  await user.type(nameInput, 'frame-list')
  await user.click(within(dialog).getByRole('button', { name: '복제해서 편집' }))

  // 복제 뒤 새 경로의 편집기가 템플릿·설정을 다시 받는다. 병렬 실행에서 기본 1초를 넘긴 적이 있어 여유를 준다.
  await waitFor(() => expect(router.state.location.pathname).toBe('/p/demo/templates/frame-list/edit'), { timeout: 3000 })
  const [create] = a.find('PUT', '/projects/demo/templates/frame-list')
  expect(header(create!, 'If-None-Match')).toBe('*')
  expect(body(create!)).toEqual(BUILTIN)
  expect(router.state.location.search).toContain('shot=list')

  // 설정 변경(장의 template)은 아직 저장하지 않았다 — 편집기는 dirty 로 연다.
  const bar = await screen.findByRole('toolbar', { name: '편집기 도구' }, { timeout: 3000 })
  expect(within(bar).getByText('project/frame-list')).toBeTruthy()
  expect(within(bar).getByText('저장 안 된 변경')).toBeTruthy()
  expect(a.find('PUT', '/projects/demo/config')).toHaveLength(0)
  expect((within(bar).getByLabelText('장') as HTMLSelectElement).value).toBe('list')

  await user.click(within(bar).getByRole('button', { name: '저장' }))
  await waitFor(() => expect(a.find('PUT', '/projects/demo/config')).toHaveLength(1))
  const [put] = a.find('PUT', '/projects/demo/config')
  expect(header(put!, 'If-Match')).toBe('"v7"')
  const shots = (body(put!) as ConfigResponse['config']).profiles.appstore!.shots
  expect(shots).toEqual([
    { id: 'home', template: 'project/frame' },
    { id: 'list', template: 'project/frame-list' },
  ])
  // 템플릿 자체는 바꾸지 않았으니 다시 보내지 않는다.
  expect(a.find('PUT', '/projects/demo/templates/frame-list')).toHaveLength(1)
  expect(await screen.findByText('저장했어요.')).toBeTruthy()
})

test('declining to duplicate opens the builtin read-only', async () => {
  const a = api()
  const user = userEvent.setup()
  renderEditor('/p/demo/templates/builtin/appstore-frame/edit?profile=appstore&shot=list')
  const dialog = await screen.findByRole('dialog', { name: '복제해서 편집할까요?' })
  await user.click(within(dialog).getByRole('button', { name: '읽기 전용으로 보기' }))
  const bar = screen.getByRole('toolbar', { name: '편집기 도구' })
  expect(within(bar).getByText('읽기 전용')).toBeTruthy()
  expect(within(bar).queryByRole('button', { name: '저장' })).toBeNull()
  expect(within(screen.getByRole('region', { name: '레이어' })).queryByRole('button', { name: '고른 레이어 삭제' })).toBeNull()
  expect(a.calls.filter((c) => c.method !== 'GET')).toHaveLength(0)
})

test('a failed template save holds the config change and says so', async () => {
  const a = api({
    'PUT /projects/demo/templates/frame-list': (call: Call) =>
      header(call, 'If-None-Match') === '*'
        ? json({ version: 1, outputs: 0, queued: 0, unchanged: 0, failed: 0, removed: 0 }, 201)
        : json({ error: { code: 'version_conflict', message: '템플릿 판이 다르다' }, version: 2 }, 412),
    'GET /projects/demo/templates/frame-list': () => withEtag(BUILTIN, 1),
    'PUT /projects/demo/config': { version: 8, outputs: 0, queued: 0, unchanged: 0, failed: 0, removed: 0 },
  })
  const user = userEvent.setup()
  const router = renderEditor('/p/demo/templates/builtin/appstore-frame/edit?profile=appstore&shot=list')
  const dialog = await screen.findByRole('dialog', { name: '복제해서 편집할까요?' })
  const nameInput = within(dialog).getByLabelText('새 템플릿 이름')
  await user.clear(nameInput)
  await user.type(nameInput, 'frame-list')
  await user.click(within(dialog).getByRole('button', { name: '복제해서 편집' }))
  await waitFor(() => expect(router.state.location.pathname).toBe('/p/demo/templates/frame-list/edit'), { timeout: 3000 })

  // 템플릿도 고친 뒤 저장 — 템플릿이 412 라 장의 template 을 바꾼 설정은 보내지 않는다.
  const layers = await screen.findByRole('region', { name: '레이어' }, { timeout: 3000 })
  await user.click(within(layers).getByRole('button', { name: /screen/ }))
  await user.click(within(layers).getByRole('button', { name: '고른 레이어 삭제' }))
  await saveConfirmed(user)

  expect(await screen.findByRole('alert', { name: '템플릿 판 충돌' })).toBeTruthy()
  expect(a.find('PUT', '/projects/demo/config')).toHaveLength(0)
  expect(screen.getByRole('status').textContent).toContain('설정: 보류')
  expect(screen.getByText('저장 안 된 변경')).toBeTruthy()
})

test('a failed reload after save keeps the editor and its unsaved edits', async () => {
  let failReload = false
  const a = api({
    'GET /projects/demo/config': () =>
      failReload ? json({ error: { code: 'internal', message: '서버 오류' }, version: 0 }, 500) : withEtag(CONFIG, CONFIG.version),
    'PUT /projects/demo/templates/frame-list': (call: Call) => {
      if (header(call, 'If-None-Match') === '*')
        return json({ version: 1, outputs: 0, queued: 0, unchanged: 0, failed: 0, removed: 0 }, 201)
      // 템플릿은 저장되고, 그 뒤 다시 불러오기(설정)가 실패한다.
      failReload = true
      return json({ version: 2, outputs: 0, queued: 0, unchanged: 0, failed: 0, removed: 0 })
    },
    'GET /projects/demo/templates/frame-list': () => withEtag(BUILTIN, 1),
    'PUT /projects/demo/config': () => json({ error: { code: 'internal', message: '설정 저장 실패' } }, 500),
  })
  const user = userEvent.setup()
  const router = renderEditor('/p/demo/templates/builtin/appstore-frame/edit?profile=appstore&shot=list')
  const dialog = await screen.findByRole('dialog', { name: '복제해서 편집할까요?' })
  const nameInput = within(dialog).getByLabelText('새 템플릿 이름')
  await user.clear(nameInput)
  await user.type(nameInput, 'frame-list')
  await user.click(within(dialog).getByRole('button', { name: '복제해서 편집' }))
  const layers = await screen.findByRole('region', { name: '레이어' }, { timeout: 3000 })
  await user.click(within(layers).getByRole('button', { name: /screen/ }))
  await user.click(within(layers).getByRole('button', { name: '고른 레이어 삭제' }))
  await saveConfirmed(user)

  // 저장 뒤 다시 불러오기가 실패해도 편집기는 남고, 저장 못 한 설정 변경과 떠나기 확인도 남는다.
  const banner = await screen.findByRole('alert', { name: '다시 불러오기 실패' })
  expect(banner.textContent).toContain('서버 오류')
  expect(screen.getByRole('toolbar', { name: '편집기 도구' })).toBeTruthy()
  expect(screen.getByText('저장 안 된 변경')).toBeTruthy()
  expect(within(screen.getByRole('region', { name: '레이어' })).queryByRole('button', { name: /screen/ })).toBeNull()
  // 되돌리기 기록도 그대로다.
  expect(isOff(screen.getByRole('button', { name: /되돌리기/ }))).toBe(false)

  await user.click(screen.getByRole('link', { name: '템플릿' }))
  const leave = await screen.findByRole('alertdialog', { name: '저장하지 않은 변경이 있어요' })
  await user.click(within(leave).getByRole('button', { name: '머무르기' }))
  expect(router.state.location.pathname).toBe('/p/demo/templates/frame-list/edit')

  // 다시 시도가 성공하면 배너가 걷힌다.
  failReload = false
  await user.click(within(banner).getByRole('button', { name: '다시 시도' }))
  await waitFor(() => expect(screen.queryByRole('alert', { name: '다시 불러오기 실패' })).toBeNull())
  expect(screen.getByText('저장 안 된 변경')).toBeTruthy()
  expect(a.find('PUT', '/projects/demo/config')).toHaveLength(1)
})

test('duplicate from the editor suggests a name that is still free', async () => {
  api({
    'GET /projects/demo/templates': [
      { name: 'appstore-frame-copy', builtin: false, size: [1, 1], updatedAt: null, version: 1, usedBy: [] },
    ],
  })
  renderEditor('/p/demo/templates/builtin/appstore-frame/edit?profile=appstore&shot=list&locale=ko')
  const dialog = await screen.findByRole('dialog', { name: '복제해서 편집할까요?' })
  const input = within(dialog).getByLabelText('새 템플릿 이름') as HTMLInputElement
  await waitFor(() => expect(input.value).toBe('appstore-frame-copy-2'))
})
