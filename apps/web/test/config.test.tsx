import { builtinPresets, type ConfigResponse, type ConfigVersionInfo, type PresetInfo, type TemplateInfo } from '@mintage/core/light'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { Config } from '../src/pages/Config.tsx'
import { fakeApi, json, renderRoute, type Call } from './fake-api.tsx'

afterEach(() => vi.unstubAllGlobals())

const CONFIG: ConfigResponse = {
  version: 3,
  config: {
    locales: ['ko', 'en'],
    defaultLocale: 'ko',
    profiles: {
      appstore: {
        preset: 'appstore',
        shots: [{ id: 'home', sources: { screen: 'screen-home' }, vars: { title: { ko: '한눈에', en: 'At a glance' } } }],
      },
      og: { preset: 'web/og', background: '#0F172A', vars: { title: 'Notes' } },
    },
  },
}

const PRESETS: PresetInfo[] = builtinPresets.list().map((p) => ({ ...p, builtin: true, usedBy: [] }))

const TEMPLATES: TemplateInfo[] = [
  { name: 'og-basic', builtin: true, size: [1200, 630], updatedAt: null, version: 0, usedBy: [{ profile: 'og', shots: null }] },
  { name: 'appstore-frame', builtin: true, size: [0, 0], updatedAt: null, version: 0, usedBy: [{ profile: 'appstore', shots: ['home'] }] },
  { name: 'card', builtin: false, size: [1200, 630], updatedAt: '2026-12-01T10:00:00.000Z', version: 1, usedBy: [] },
]

const VERSIONS: ConfigVersionInfo[] = [
  { version: 3, createdAt: '2026-12-02T10:00:00.000Z', tokenName: null },
  { version: 2, createdAt: '2026-12-01T10:00:00.000Z', tokenName: 'ci' },
  { version: 1, createdAt: '2026-11-30T10:00:00.000Z', tokenName: null },
]

const textTemplate = (slot: string) => ({
  size: [1200, 630],
  layers: [
    { type: 'image', slot },
    { type: 'text', var: 'title', x: 0, y: 0, font: 'Pretendard', size: 40 },
  ],
})

/** GET config 는 ETag 를 함께 낸다. */
function withEtag(body: ConfigResponse): Response {
  return new Response(JSON.stringify(body), {
    headers: { 'content-type': 'application/json', ETag: `"v${body.version}"` },
  })
}

function api(extra: Record<string, unknown> = {}) {
  return fakeApi({
    'GET /projects/demo/config': () => withEtag(CONFIG),
    'GET /projects/demo/config/versions': VERSIONS,
    'GET /presets': PRESETS,
    'GET /projects/demo/templates': TEMPLATES,
    'GET /templates/builtin/og-basic': textTemplate('logo'),
    'GET /templates/builtin/appstore-frame': textTemplate('screen'),
    'GET /fonts': [{ name: 'Pretendard', weight: 400, style: 'normal', hash: null, builtin: true }],
    ...extra,
  })
}

function renderConfig() {
  return renderRoute('/p/demo/config', '/p/:p/config', <Config />)
}

const header = (call: Call, name: string) => new Headers(call.init.headers).get(name)
const body = (call: Call) => JSON.parse(String(call.init.body)) as unknown

async function openProfile(user: ReturnType<typeof userEvent.setup>, name: string) {
  const list = await screen.findByRole('region', { name: '프로필 목록' })
  await user.click(within(list).getByRole('button', { name }))
  return screen.getByRole('region', { name: '프로필 편집' })
}

test('form shows device and shot fields only for presets that have them', async () => {
  api()
  const user = userEvent.setup()
  renderConfig()

  let form = await openProfile(user, 'appstore')
  expect(within(form).getByRole('group', { name: '기기' })).toBeTruthy()
  expect(within(form).getByRole('heading', { name: /^장/ })).toBeTruthy()
  // 장의 변수는 언어마다 칸이 있다.
  expect((within(form).getByLabelText('home · title · en') as HTMLInputElement).value).toBe('At a glance')

  form = await openProfile(user, 'og')
  expect(within(form).queryByRole('group', { name: '기기' })).toBeNull()
  expect(within(form).queryByRole('heading', { name: /^장/ })).toBeNull()
  expect(within(form).queryByLabelText('너비')).toBeNull()
  // og 는 템플릿 종류라 템플릿·배경·변수 칸이 있고, 원본 자리는 템플릿의 이미지 자리다.
  expect(within(form).getByLabelText('템플릿')).toBeTruthy()
  expect((within(form).getByLabelText('배경색') as HTMLInputElement).value).toBe('#0F172A')
  expect(within(form).getByLabelText('logo 자리의 원본')).toBeTruthy()

  // 프리셋을 custom 으로 바꾸면 크기 칸이 생긴다.
  await user.selectOptions(within(form).getByLabelText('프리셋'), 'custom')
  expect(within(form).getByLabelText('너비')).toBeTruthy()
  expect(within(form).getByLabelText('높이')).toBeTruthy()
})

test('save sends If-Match of loaded version', async () => {
  const a = api({ 'PUT /projects/demo/config': () => json({ version: 4, outputs: 6, queued: 2, unchanged: 4, failed: 0, removed: 0 }) })
  const user = userEvent.setup()
  renderConfig()

  const form = await openProfile(user, 'og')
  const bg = within(form).getByLabelText('배경색')
  await user.clear(bg)
  await user.type(bg, '#FFFFFF')
  expect(screen.getByText(/^저장하지 않은 변경 \d/)).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'v4 로 저장' }))

  await waitFor(() => expect(a.find('PUT', '/projects/demo/config')).toHaveLength(1))
  const [put] = a.find('PUT', '/projects/demo/config')
  expect(header(put, 'If-Match')).toBe('"v3"')
  expect(header(put, 'X-Mintage-Client')).toBe('web')
  const sent = body(put) as typeof CONFIG.config
  expect(sent.profiles.og).toEqual({ preset: 'web/og', background: '#FFFFFF', vars: { title: 'Notes' } })
  expect(sent.profiles.appstore).toEqual(CONFIG.config.profiles.appstore)
  expect((await screen.findByRole('status')).textContent).toContain('v4')
})

test('422 issue renders next to field', async () => {
  api({
    'PUT /projects/demo/config': () =>
      json(
        {
          error: {
            code: 'invalid_config',
            message: '설정이 올바르지 않습니다',
            issues: [
              { path: 'profiles.og.background', message: '색 코드가 아닙니다' },
              { path: 'defaultLocale', message: 'locales 에 없는 언어입니다: fr' },
            ],
          },
        },
        422,
      ),
  })
  const user = userEvent.setup()
  renderConfig()

  const form = await openProfile(user, 'og')
  await user.type(within(form).getByLabelText('배경색'), 'x')
  await user.click(screen.getByRole('button', { name: 'v4 로 저장' }))

  const bg = within(form).getByLabelText('배경색')
  await waitFor(() => expect(bg.getAttribute('aria-invalid')).toBe('true'))
  const describedBy = bg.getAttribute('aria-describedby')!
  expect(document.getElementById(describedBy)!.textContent).toContain('색 코드가 아닙니다')
  // 프로필 밖의 이슈는 그 칸(기본 언어) 옆에 붙는다.
  const defaultLocale = screen.getByLabelText('기본 언어')
  expect(document.getElementById(defaultLocale.getAttribute('aria-describedby')!)!.textContent).toContain('locales 에 없는 언어')
  // 이슈가 있는 프로필은 목록에서도 글자로 알린다.
  const list = screen.getByRole('region', { name: '프로필 목록' })
  expect(within(list).getByRole('button', { name: /og/ }).textContent).toContain('오류')
})

test('412 keeps local edits and offers reload', async () => {
  let current: ConfigResponse = CONFIG
  const a = api({
    'GET /projects/demo/config': () => withEtag(current),
    'PUT /projects/demo/config': (call: Call) =>
      header(call, 'If-Match') === '"v4"'
        ? json({ version: 5, outputs: 6, queued: 1, unchanged: 5, failed: 0, removed: 0 })
        : json({ error: { code: 'version_conflict', message: '설정 판이 바뀌었습니다' }, version: 4 }, 412),
  })
  const user = userEvent.setup()
  renderConfig()

  const form = await openProfile(user, 'og')
  const bg = within(form).getByLabelText('배경색')
  await user.clear(bg)
  await user.type(bg, '#123456')
  // 그사이 다른 곳(CLI)에서 v4 가 저장됐다.
  current = {
    version: 4,
    config: { ...CONFIG.config, profiles: { ...CONFIG.config.profiles, favicon: { preset: 'favicon' } } },
  }
  await user.click(screen.getByRole('button', { name: 'v4 로 저장' }))

  const banner = await screen.findByRole('alert', { name: '판 충돌' })
  expect(banner.textContent).toContain('다른 곳에서 바뀌었어요')
  expect(banner.textContent).toContain('v4')
  expect((within(form).getByLabelText('배경색') as HTMLInputElement).value).toBe('#123456')

  const gets = a.find('GET', '/projects/demo/config').length
  await user.click(within(banner).getByRole('button', { name: '다시 불러오기' }))
  await waitFor(() => expect(a.find('GET', '/projects/demo/config').length).toBeGreaterThan(gets))

  // 서버 판과 내 문서를 나란히 본다. 내 변경은 그대로다.
  const compare = await screen.findByRole('region', { name: '판 비교' })
  expect(within(compare).getByLabelText('서버 v4').textContent).toContain('favicon')
  expect(within(compare).getByLabelText('내 문서').textContent).toContain('#123456')
  expect((within(screen.getByRole('region', { name: '프로필 편집' })).getByLabelText('배경색') as HTMLInputElement).value).toBe('#123456')

  // 내 문서로 계속하면 새 판(v4)을 If-Match 로 저장한다.
  await user.click(within(compare).getByRole('button', { name: '내 문서로 계속' }))
  await user.click(screen.getByRole('button', { name: 'v5 로 저장' }))
  await waitFor(() => expect(a.find('PUT', '/projects/demo/config')).toHaveLength(2))
  const [, second] = a.find('PUT', '/projects/demo/config')
  expect(header(second, 'If-Match')).toBe('"v4"')
  expect((body(second) as typeof CONFIG.config).profiles.og.background).toBe('#123456')
})

test('json view edit round-trips to form', async () => {
  const a = api()
  const user = userEvent.setup()
  renderConfig()
  await screen.findByRole('region', { name: '프로필 목록' })

  await user.click(screen.getByRole('button', { name: 'JSON 으로 보기' }))
  const editor = screen.getByLabelText('설정 JSON') as HTMLTextAreaElement
  const doc = JSON.parse(editor.value) as typeof CONFIG.config
  expect(doc).toEqual(CONFIG.config)

  // 고장 난 JSON 은 저장을 막는다.
  fireEvent.change(editor, { target: { value: '{ "locales": [' } })
  expect(screen.getByRole('alert').textContent).toContain('JSON')
  expect((screen.getByRole('button', { name: 'v4 로 저장' }) as HTMLButtonElement).disabled).toBe(true)
  expect((screen.getByRole('button', { name: '폼으로 보기' }) as HTMLButtonElement).disabled).toBe(true)

  const edited = { ...doc, profiles: { ...doc.profiles, og: { ...doc.profiles.og, background: '#ABCDEF' } } }
  fireEvent.change(editor, { target: { value: JSON.stringify(edited, null, 2) } })
  await user.click(screen.getByRole('button', { name: '폼으로 보기' }))

  const form = await openProfile(user, 'og')
  expect((within(form).getByLabelText('배경색') as HTMLInputElement).value).toBe('#ABCDEF')

  // 폼에서 고친 것도 JSON 보기에 그대로 보인다.
  await user.clear(within(form).getByLabelText('배경색'))
  await user.type(within(form).getByLabelText('배경색'), '#000000')
  await user.click(screen.getByRole('button', { name: 'JSON 으로 보기' }))
  const again = JSON.parse((screen.getByLabelText('설정 JSON') as HTMLTextAreaElement).value) as typeof CONFIG.config
  expect(again.profiles.og.background).toBe('#000000')
  expect(a.find('PUT', '/projects/demo/config')).toHaveLength(0)
})

test('revert posts version with current ifMatch', async () => {
  const a = api({
    'POST /projects/demo/config/revert': () => json({ version: 4, outputs: 6, queued: 3, unchanged: 3, failed: 0, removed: 0 }),
  })
  const user = userEvent.setup()
  renderConfig()

  const history = await screen.findByRole('list', { name: '판 이력' })
  const items = within(history).getAllByRole('listitem')
  expect(items).toHaveLength(3)
  // 지금 판에는 되돌리기가 없다.
  expect(within(items[0]).queryByRole('button')).toBeNull()
  expect(items[1].textContent).toContain('ci')

  await user.click(within(items[1]).getByRole('button', { name: '이 판으로 되돌리기' }))
  const dialog = screen.getByRole('dialog', { name: 'v2 로 되돌리기' })
  await user.click(within(dialog).getByRole('button', { name: '되돌리기' }))

  await waitFor(() => expect(a.find('POST', '/projects/demo/config/revert')).toHaveLength(1))
  const [post] = a.find('POST', '/projects/demo/config/revert')
  expect(body(post)).toEqual({ version: 2, ifMatch: '"v3"' })
  expect(header(post, 'X-Mintage-Client')).toBe('web')
})

test('failed reload after 412 keeps the draft and offers retry', async () => {
  let failing = false
  const a = api({
    'GET /projects/demo/config': () => (failing ? json({ error: { code: 'internal', message: '서버 오류' } }, 500) : withEtag(CONFIG)),
    'PUT /projects/demo/config': () => json({ error: { code: 'version_conflict', message: '설정 판이 바뀌었습니다' }, version: 4 }, 412),
  })
  const user = userEvent.setup()
  renderConfig()

  const form = await openProfile(user, 'og')
  const bg = within(form).getByLabelText('배경색')
  await user.clear(bg)
  await user.type(bg, '#123456')
  await user.click(screen.getByRole('button', { name: 'v4 로 저장' }))
  const banner = await screen.findByRole('alert', { name: '판 충돌' })

  failing = true
  const gets = a.find('GET', '/projects/demo/config').length
  await user.click(within(banner).getByRole('button', { name: '다시 불러오기' }))
  await waitFor(() => expect(a.find('GET', '/projects/demo/config').length).toBeGreaterThan(gets))

  // 화면 전체가 오류로 바뀌지 않고, 초안과 충돌 배너가 그대로 남는다. 비교는 열리지 않는다.
  const loadError = await screen.findByRole('alert', { name: '불러오기 실패' })
  expect(loadError.textContent).toContain('서버 오류')
  expect((within(screen.getByRole('region', { name: '프로필 편집' })).getByLabelText('배경색') as HTMLInputElement).value).toBe('#123456')
  expect(screen.getByRole('alert', { name: '판 충돌' })).toBeTruthy()
  expect(screen.queryByRole('region', { name: '판 비교' })).toBeNull()

  // 다시 시도가 성공하면 오류 배너가 사라진다.
  failing = false
  await user.click(within(loadError).getByRole('button', { name: '다시 시도' }))
  await waitFor(() => expect(screen.queryByRole('alert', { name: '불러오기 실패' })).toBeNull())
  expect((within(screen.getByRole('region', { name: '프로필 편집' })).getByLabelText('배경색') as HTMLInputElement).value).toBe('#123456')
})

test('first load failure shows the error page', async () => {
  api({ 'GET /projects/demo/config': () => json({ error: { code: 'internal', message: '서버 오류' } }, 500) })
  renderConfig()
  expect((await screen.findByRole('alert')).textContent).toContain('서버 오류')
  expect(screen.queryByRole('region', { name: '프로필 목록' })).toBeNull()
})

test('shot with its own template shows that template slots and vars', async () => {
  const promo = {
    size: [1320, 2868],
    layers: [
      { type: 'image', slot: 'badge' },
      { type: 'text', var: 'subtitle', x: 0, y: 0, font: 'Pretendard', size: 40 },
    ],
  }
  api({
    'GET /projects/demo/config': () =>
      withEtag({
        version: 3,
        config: {
          ...CONFIG.config,
          profiles: {
            appstore: { preset: 'appstore', shots: [{ id: 'home' }, { id: 'promo', template: 'project/promo' }] },
          },
        },
      }),
    'GET /projects/demo/templates/promo': promo,
  })
  const user = userEvent.setup()
  renderConfig()
  const form = await openProfile(user, 'appstore')

  // 장의 칸은 그 장이 쓰는 템플릿(core templateFor)의 자리·변수다.
  expect(await within(form).findByLabelText('promo · badge 자리')).toBeTruthy()
  expect(within(form).getByLabelText('promo · subtitle · ko')).toBeTruthy()
  expect(within(form).queryByLabelText('promo · screen 자리')).toBeNull()
  expect(within(form).getByLabelText('home · screen 자리')).toBeTruthy()
  expect(within(form).queryByLabelText('home · badge 자리')).toBeNull()
  expect(within(form).queryByLabelText('home · subtitle · ko')).toBeNull()
  // 프로필 칸(모든 장의 기본값)은 장들이 쓰는 템플릿을 모두 센다.
  expect(within(form).getByLabelText('screen 자리의 원본')).toBeTruthy()
  expect(within(form).getByLabelText('badge 자리의 원본')).toBeTruthy()
  expect(within(form).getByLabelText('subtitle · en')).toBeTruthy()
})

test('profile form links to the template editor per profile and per shot', async () => {
  api({
    'GET /projects/demo/config': () =>
      withEtag({
        version: 3,
        config: {
          ...CONFIG.config,
          profiles: {
            appstore: { preset: 'appstore', shots: [{ id: 'home' }, { id: 'promo', template: 'project/promo' }] },
            og: { preset: 'web/og', template: 'project/card' },
          },
        },
      }),
    'GET /projects/demo/templates/promo': textTemplate('badge'),
    'GET /projects/demo/templates/card': textTemplate('logo'),
  })
  const user = userEvent.setup()
  renderConfig()

  let form = await openProfile(user, 'appstore')
  // 장마다 그 장이 쓰는 템플릿(core templateFor)으로 연다. 내장 템플릿은 편집기가 복제를 묻는다.
  expect(within(form).getByRole('link', { name: 'home 장 템플릿 편집' }).getAttribute('href')).toBe(
    '/p/demo/templates/builtin/appstore-frame/edit?profile=appstore&shot=home',
  )
  expect(within(form).getByRole('link', { name: 'promo 장 템플릿 편집' }).getAttribute('href')).toBe(
    '/p/demo/templates/promo/edit?profile=appstore&shot=promo',
  )
  // 프로필의 링크는 첫 장의 조합으로 연다.
  expect(within(form).getByRole('link', { name: '템플릿 편집' }).getAttribute('href')).toBe(
    '/p/demo/templates/builtin/appstore-frame/edit?profile=appstore&shot=home',
  )

  form = await openProfile(user, 'og')
  expect(within(form).getByRole('link', { name: '템플릿 편집' }).getAttribute('href')).toBe('/p/demo/templates/card/edit?profile=og')
})

test('leaving with an unsaved config draft asks, a clean one does not', async () => {
  api({ 'GET /projects/demo/templates/card': textTemplate('logo') })
  const user = userEvent.setup()
  const { router } = renderRoute('/p/demo/config', '/p/:p/config', <Config />, { '/p/:p/templates/builtin/:name/edit': '편집기' })
  let form = await openProfile(user, 'og')

  // 깨끗하면 묻지 않고 간다.
  await user.click(within(form).getByRole('link', { name: '템플릿 편집' }))
  expect(await screen.findByText('편집기')).toBeTruthy()
  expect(screen.queryByRole('dialog')).toBeNull()

  await router.navigate('/p/demo/config')
  form = await openProfile(user, 'og')
  await user.type(within(form).getByLabelText('배경색'), '0')
  await user.click(within(form).getByRole('link', { name: '템플릿 편집' }))
  const dialog = await screen.findByRole('dialog', { name: '저장하지 않은 변경이 있어요' })
  await user.click(within(dialog).getByRole('button', { name: '머무르기' }))
  expect(router.state.location.pathname).toBe('/p/demo/config')
  expect((screen.getByLabelText('배경색') as HTMLInputElement).value).toBe('#0F172A0')

  // 탭 닫기도 묻는다.
  const unload = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(unload)
  expect(unload.defaultPrevented).toBe(true)
})

test('json view saves null as null, not the server document', async () => {
  const a = api({
    'PUT /projects/demo/config': () =>
      json(
        { error: { code: 'invalid_config', message: '설정이 올바르지 않습니다', issues: [{ path: '', message: '객체여야 합니다' }] } },
        422,
      ),
  })
  const user = userEvent.setup()
  renderConfig()
  await user.click(await screen.findByRole('button', { name: 'JSON 으로 보기' }))
  fireEvent.change(screen.getByLabelText('설정 JSON'), { target: { value: 'null' } })
  await user.click(screen.getByRole('button', { name: 'v4 로 저장' }))
  await waitFor(() => expect(a.find('PUT', '/projects/demo/config')).toHaveLength(1))
  expect(body(a.find('PUT', '/projects/demo/config')[0]!)).toBeNull()
})

test('json view follows a newer server version until it is edited', async () => {
  let current: ConfigResponse = CONFIG
  const a = api({
    'GET /projects/demo/config': () => withEtag(current),
    'PUT /projects/demo/config': () => json({ error: { code: 'version_conflict', message: '설정 판이 바뀌었습니다' }, version: 5 }, 412),
  })
  const user = userEvent.setup()
  const { client } = renderConfig()
  await user.click(await screen.findByRole('button', { name: 'JSON 으로 보기' }))
  const text = () => (screen.getByLabelText('설정 JSON') as HTMLTextAreaElement).value
  const bump = async (version: number) => {
    current = { version, config: { ...CONFIG.config, profiles: { ...CONFIG.config.profiles, [`v${version}`]: { preset: 'favicon' } } } }
    await act(() => client.invalidateQueries())
  }

  // 고치기 전에는 새 판의 글자를 보인다.
  await bump(4)
  await waitFor(() => expect(text()).toContain('"v4"'))

  // 깨진 글자라도 치기 시작했으면 그때의 판(v4)이 바탕이다. 그 뒤의 판을 모르고 덮어쓰지 않는다.
  const typed = text()
  fireEvent.change(screen.getByLabelText('설정 JSON'), { target: { value: `${typed},` } })
  await bump(5)
  expect(text()).toBe(`${typed},`)
  fireEvent.change(screen.getByLabelText('설정 JSON'), { target: { value: typed.replace('"ko"', '"ja"') } })
  await user.click(screen.getByRole('button', { name: 'v5 로 저장' }))
  await waitFor(() => expect(a.find('PUT', '/projects/demo/config')).toHaveLength(1))
  expect(header(a.find('PUT', '/projects/demo/config')[0]!, 'If-Match')).toBe('"v4"')
  expect(await screen.findByRole('alert', { name: '판 충돌' })).toBeTruthy()
})
