import type { CustomPresetResponse, PresetInfo } from '@mintage/core/light'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { Presets } from '../src/pages/Presets.tsx'
import { fakeApi, json, renderRoute, type Call } from './fake-api.tsx'

afterEach(() => vi.unstubAllGlobals())

const png = (name: string, width: number, height: number, alpha = true) => ({ name, width, height, format: 'png' as const, alpha })
const SOURCE = { url: 'https://support.google.com/googleplay', checkedAt: '2026-12-04' }

const FAVICON: PresetInfo = {
  id: 'favicon',
  version: 1,
  target: 'favicon',
  title: 'Favicon set',
  kind: 'favicon',
  localized: false,
  outputs: [png('favicon', 512, 512)],
  sources: [],
  builtin: true,
  usedBy: [{ project: 'tote-notes', profile: 'favicon' }],
}

const APPSTORE: PresetInfo = {
  id: 'appstore',
  version: 1,
  target: 'appstore',
  title: 'App Store screenshots',
  kind: 'template',
  localized: true,
  outputs: [png('screenshot', 1320, 2868, false)],
  devices: { 'iphone-6.9': { title: 'iPhone 6.9"', width: 1320, height: 2868, frame: { radius: 120, bezel: 40, color: '#111' } } },
  defaultTemplate: 'builtin/appstore-frame',
  constraints: { minCount: 1, maxCount: 10 },
  localeMap: { ko: 'ko', en: 'en-US' },
  sources: [SOURCE],
  builtin: true,
  usedBy: [],
}

const PLAY: PresetInfo = {
  id: 'custom/play-feature',
  version: 3,
  target: 'custom',
  title: 'Play 그래픽 이미지',
  kind: 'template',
  localized: true,
  outputs: [png('feature', 1024, 500, false)],
  constraints: { maxCount: 1 },
  localeMap: { ko: 'ko-KR' },
  sources: [SOURCE],
  builtin: false,
  usedBy: [
    { project: 'tote-notes', profile: 'play' },
    { project: 'keyring-notes', profile: 'play' },
  ],
}

const SPARE: PresetInfo = { ...PLAY, id: 'custom/spare', title: '안 쓰는 프리셋', version: 1, usedBy: [] }

const { id: _id, kind: _kind, version: _version, target: _target, builtin: _builtin, usedBy: _usedBy, ...PLAY_DEF } = PLAY
const playResponse: CustomPresetResponse = { version: 3, preset: PLAY_DEF }

function withEtag(body: unknown, version: number) {
  return () => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json', ETag: `"v${version}"` } })
}

const ROUTES = {
  'GET /presets': [FAVICON, APPSTORE, PLAY, SPARE],
  'GET /presets/custom/play-feature': withEtag(playResponse, 3),
  'GET /presets/custom/spare': withEtag({ version: 1, preset: { ...PLAY_DEF, title: '안 쓰는 프리셋' } }, 1),
}

const renderPresets = () => renderRoute('/presets', '/presets', <Presets />)

async function openEditor(user: ReturnType<typeof userEvent.setup>, id: string) {
  const row = await screen.findByRole('row', { name: new RegExp(id) })
  await user.click(within(row).getByRole('button', { name: '편집' }))
  const panel = await screen.findByRole('region', { name: '프리셋 편집' })
  await within(panel).findByDisplayValue(id === PLAY.id ? PLAY.title : SPARE.title)
  return panel
}

const header = (call: Call, name: string) => new Headers(call.init.headers).get(name)

test('bundle preset has no clone action', async () => {
  fakeApi(ROUTES)
  renderPresets()

  const favicon = await screen.findByRole('row', { name: /favicon/ })
  expect(within(favicon).queryByRole('button', { name: '복제' })).toBeNull()
  expect(within(favicon).getByText('복제 불가')).toBeTruthy()
  expect(within(favicon).getByText(/묶음/)).toBeTruthy()

  const appstore = screen.getByRole('row', { name: /appstore/ })
  expect(within(appstore).getByRole('button', { name: '복제' })).toBeTruthy()
  expect(within(appstore).getByText('iphone-6.9 1320×2868')).toBeTruthy()

  // 사용자 프리셋은 편집만 있다.
  const play = screen.getByRole('row', { name: /custom\/play-feature/ })
  expect(within(play).getByRole('button', { name: '편집' })).toBeTruthy()
  expect(within(play).queryByRole('button', { name: '복제' })).toBeNull()
})

test('preset filter shows builtin or own presets', async () => {
  fakeApi(ROUTES)
  const user = userEvent.setup()
  renderPresets()
  await screen.findByRole('row', { name: /favicon/ })

  await user.click(screen.getByRole('button', { name: '내 프리셋 2' }))
  expect(screen.queryByRole('row', { name: /favicon/ })).toBeNull()
  expect(screen.getByRole('row', { name: /custom\/spare/ })).toBeTruthy()
  await user.click(screen.getByRole('button', { name: '내장 2' }))
  expect(screen.queryByRole('row', { name: /custom\/spare/ })).toBeNull()
  expect(screen.getByRole('button', { name: '내장 2' }).getAttribute('aria-pressed')).toBe('true')
  expect(screen.getByRole('link', { name: '규격표 다운로드' }).getAttribute('href')).toBe('/api/v1/orgs/default/presets?format=table')
})

test('clone copies a builtin template preset into a new custom preset', async () => {
  const api = fakeApi({ ...ROUTES, 'PUT /presets/custom/appstore-copy': () => json({ version: 1, projects: [] }, 201) })
  const user = userEvent.setup()
  renderPresets()

  const appstore = await screen.findByRole('row', { name: /appstore/ })
  await user.click(within(appstore).getByRole('button', { name: '복제' }))
  const panel = screen.getByRole('region', { name: '프리셋 편집' })
  expect((within(panel).getByLabelText('이름') as HTMLInputElement).value).toBe('appstore-copy')
  await user.click(within(panel).getByRole('button', { name: '저장' }))

  await waitFor(() => expect(api.find('PUT', '/presets/custom/appstore-copy')).toHaveLength(1))
  const [put] = api.find('PUT', '/presets/custom/appstore-copy')
  expect(header(put, 'If-None-Match')).toBe('*')
  expect(header(put, 'If-Match')).toBeNull()
  const body = JSON.parse(put.init.body as string)
  expect(body).toEqual({
    title: APPSTORE.title,
    localized: true,
    outputs: APPSTORE.outputs,
    devices: APPSTORE.devices,
    defaultTemplate: 'builtin/appstore-frame',
    constraints: { minCount: 1, maxCount: 10 },
    localeMap: { ko: 'ko', en: 'en-US' },
    sources: [SOURCE],
  })
})

test('in-use preset delete is disabled with reason', async () => {
  const api = fakeApi({ ...ROUTES, 'DELETE /presets/custom/spare': () => new Response(null, { status: 204 }) })
  const user = userEvent.setup()
  renderPresets()

  let panel = await openEditor(user, PLAY.id)
  const del = within(panel).getByRole('button', { name: '삭제' })
  expect((del as HTMLButtonElement).disabled).toBe(true)
  // 이유는 글자로 보인다(툴팁만이 아니라).
  expect(within(panel).getByText('사용 중인 프리셋은 삭제할 수 없습니다.')).toBeTruthy()

  panel = await openEditor(user, SPARE.id)
  const spareDelete = within(panel).getByRole('button', { name: '삭제' })
  expect((spareDelete as HTMLButtonElement).disabled).toBe(false)
  await user.click(spareDelete)
  const dialog = screen.getByRole('alertdialog', { name: '‘custom/spare’ 프리셋을 삭제할까요?' })
  await user.click(within(dialog).getByRole('button', { name: '삭제' }))
  await waitFor(() => expect(api.find('DELETE', '/presets/custom/spare')).toHaveLength(1))
  expect(header(api.find('DELETE', '/presets/custom/spare')[0], 'If-Match')).toBe('"v1"')
})

test('preset delete 409 lists the profiles using it', async () => {
  fakeApi({
    ...ROUTES,
    'DELETE /presets/custom/spare': () =>
      json(
        {
          error: { code: 'preset_in_use', message: '사용 중인 프리셋은 삭제할 수 없습니다: wirebound/play' },
          usedBy: [{ project: 'wirebound', profile: 'play' }],
        },
        409,
      ),
  })
  const user = userEvent.setup()
  renderPresets()
  const panel = await openEditor(user, SPARE.id)
  await user.click(within(panel).getByRole('button', { name: '삭제' }))
  await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: '삭제' }))
  const alert = await within(panel).findByRole('alert')
  expect(alert.textContent).toContain('wirebound · play')
})

test('save shows profiles to regenerate', async () => {
  const api = fakeApi({
    ...ROUTES,
    'PUT /presets/custom/play-feature': () => json({ version: 4, projects: [{ project: 'tote-notes', queued: 2 }] }),
  })
  const user = userEvent.setup()
  renderPresets()
  const panel = await openEditor(user, PLAY.id)

  const notice = within(panel).getByText(/저장하면 프로필 2개의 산출물을 다시 만듭니다/)
  expect(notice.textContent).toContain('tote-notes · play')
  expect(notice.textContent).toContain('keyring-notes · play')

  const title = within(panel).getByLabelText('제목')
  await user.clear(title)
  await user.type(title, 'Play 피처 그래픽')
  await user.click(within(panel).getByRole('button', { name: '저장' }))

  await waitFor(() => expect(api.find('PUT', '/presets/custom/play-feature')).toHaveLength(1))
  const [put] = api.find('PUT', '/presets/custom/play-feature')
  expect(header(put, 'If-Match')).toBe('"v3"')
  expect(JSON.parse(put.init.body as string)).toEqual({ ...PLAY_DEF, title: 'Play 피처 그래픽' })
  expect((await within(panel).findByRole('status')).textContent).toContain('v4: 저장했습니다. 산출물 2개를 다시 만듭니다.')
})

test('preset_breaks_config lists projects', async () => {
  fakeApi({
    ...ROUTES,
    'PUT /presets/custom/play-feature': () =>
      json(
        {
          error: { code: 'preset_breaks_config', message: '이 프리셋을 사용하는 프로젝트의 설정에 오류가 생깁니다: tote-notes' },
          projects: [{ project: 'tote-notes', issues: [{ path: 'profiles.play.shots', message: '장은 1개까지입니다' }] }],
        },
        422,
      ),
  })
  const user = userEvent.setup()
  renderPresets()
  const panel = await openEditor(user, PLAY.id)
  await user.click(within(panel).getByRole('button', { name: '저장' }))

  const alert = await within(panel).findByRole('alert')
  expect(alert.textContent).toContain('이 프리셋을 사용하는 프로젝트의 설정에 오류가 생깁니다')
  expect(alert.textContent).toContain('tote-notes')
  expect(alert.textContent).toContain('profiles.play.shots')
  expect(alert.textContent).toContain('장은 1개까지입니다')
})

test('preset save 412 keeps my changes and compares', async () => {
  fakeApi({
    ...ROUTES,
    'PUT /presets/custom/play-feature': () =>
      json({ error: { code: 'version_conflict', message: '다른 곳에서 프리셋을 변경했습니다(현재 버전 5)' }, version: 5 }, 412),
  })
  const user = userEvent.setup()
  renderPresets()
  const panel = await openEditor(user, PLAY.id)
  const title = within(panel).getByLabelText('제목')
  await user.clear(title)
  await user.type(title, '내 제목')
  await user.click(within(panel).getByRole('button', { name: '저장' }))

  const conflict = await within(panel).findByRole('alert', { name: '버전 충돌' })
  expect(conflict.textContent).toContain('v5')
  expect((within(panel).getByLabelText('제목') as HTMLInputElement).value).toBe('내 제목')

  await user.click(within(panel).getByRole('button', { name: '최신 버전과 비교' }))
  const compare = await within(panel).findByRole('region', { name: '버전 비교' })
  expect(compare.textContent).toContain('"title": "Play 그래픽 이미지"')
  expect(compare.textContent).toContain('"title": "내 제목"')
})

test('failed reload after 412 keeps the draft', async () => {
  let gets = 0
  fakeApi({
    ...ROUTES,
    // 처음 한 번만 성공하고 다시 불러오기는 실패한다.
    'GET /presets/custom/play-feature': () =>
      gets++ === 0 ? withEtag(playResponse, 3)() : json({ error: { code: 'internal', message: '서버 오류' } }, 500),
    'PUT /presets/custom/play-feature': () =>
      json({ error: { code: 'version_conflict', message: '다른 곳에서 프리셋을 변경했습니다(현재 버전 5)' }, version: 5 }, 412),
  })
  const user = userEvent.setup()
  renderPresets()
  const panel = await openEditor(user, PLAY.id)
  const title = within(panel).getByLabelText('제목')
  await user.clear(title)
  await user.type(title, '내 제목')
  await user.click(within(panel).getByRole('button', { name: '저장' }))
  await user.click(await within(panel).findByRole('button', { name: '최신 버전과 비교' }))

  expect((await within(panel).findByText(/서버 오류/)).textContent).toContain('서버 오류')
  expect((within(panel).getByLabelText('제목') as HTMLInputElement).value).toBe('내 제목')
  expect(within(panel).queryByRole('region', { name: '버전 비교' })).toBeNull()
})

test('duplicate device id blocks save and marks both rows', async () => {
  const api = fakeApi(ROUTES)
  const user = userEvent.setup()
  renderPresets()
  const panel = await openEditor(user, PLAY.id)

  await user.click(within(panel).getByRole('button', { name: '기기 추가' }))
  await user.click(within(panel).getByRole('button', { name: '기기 추가' }))
  for (const n of [1, 2]) {
    await user.type(within(panel).getByLabelText(`기기 ID ${n}`), 'phone')
    await user.type(within(panel).getByLabelText(`기기 너비 ${n}`), '100')
  }
  await user.click(within(panel).getByRole('button', { name: '저장' }))

  expect(within(panel).getAllByText(/기기 ID가 겹칩니다: phone/)).toHaveLength(2)
  expect(api.calls.filter((c) => c.method === 'PUT')).toHaveLength(0)
})

test('duplicate locale key blocks save and marks both rows', async () => {
  const api = fakeApi(ROUTES)
  const user = userEvent.setup()
  renderPresets()
  const panel = await openEditor(user, PLAY.id)

  // PLAY 에는 이미 ko 한 줄이 있다.
  await user.click(within(panel).getByRole('button', { name: '언어 추가' }))
  await user.type(within(panel).getByLabelText('언어 2'), 'ko')
  await user.type(within(panel).getByLabelText('폴더 이름 2'), 'ko-Hang')
  await user.click(within(panel).getByRole('button', { name: '저장' }))

  expect(within(panel).getAllByText(/언어가 겹칩니다: ko/)).toHaveLength(2)
  expect(api.calls.filter((c) => c.method === 'PUT')).toHaveLength(0)
})

test('device row without id blocks save', async () => {
  const api = fakeApi(ROUTES)
  const user = userEvent.setup()
  renderPresets()
  const panel = await openEditor(user, PLAY.id)
  await user.click(within(panel).getByRole('button', { name: '기기 추가' }))
  await user.type(within(panel).getByLabelText('기기 이름 1'), 'Phone')
  await user.click(within(panel).getByRole('button', { name: '저장' }))

  expect(within(panel).getByText(/기기 ID를 입력하세요/)).toBeTruthy()
  expect(api.calls.filter((c) => c.method === 'PUT')).toHaveLength(0)
})
