import { builtinPresets, type PresetInfo, type TemplateInfo } from '@mintage/core/light'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { Templates } from '../src/pages/Templates.tsx'
import { fakeApi, fileInput, json, renderRoute, type Call } from './fake-api.tsx'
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
  expect(within(banner).queryByRole('img', { name: '1280×320 미리보기 없음' })).toBeNull()
  const img = within(banner).getByRole('img', { name: 'builtin/banner-basic' })
  expect(img.getAttribute('src')).toBe('/api/v1/orgs/default/projects/demo/outputs/readme-banner%2F-%2F-%2Fen/files?name=readme-banner.png')
  expect(within(banner).getByText('사용 중: readme-banner')).toBeTruthy()

  const frame = screen.getByText('project/frame-dark').closest('article')!
  expect(within(frame).queryByRole('img', { name: 'project/frame-dark' })).toBeNull()
  expect(within(frame).getByRole('img', { name: '1290×2796 미리보기 없음' })).toBeTruthy()

  const og = screen.getByText('builtin/og-basic').closest('article')!
  expect(within(og).queryByText(/사용 중/)).toBeNull()
})

test('a project that did not load offers no new template or upload', async () => {
  const missing = () => json({ error: { code: 'not_found', message: '프로젝트가 없습니다: none' } }, 404)
  fakeApi({ 'GET /projects/none/templates': missing, 'GET /projects/none/outputs': missing })
  renderRoute('/p/none/templates', '/p/:p/templates', <Templates />)
  expect((await screen.findByRole('alert')).textContent).toContain('프로젝트가 없습니다: none')
  expect(screen.queryByRole('button', { name: '새 템플릿' })).toBeNull()
  expect(screen.queryByRole('form', { name: 'JSON 파일 업로드' })).toBeNull()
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

  const form = await screen.findByRole('form', { name: 'JSON 파일 업로드' })
  const file = new File(['{"size":[10,10],"layers":[{"type":"x"}]}'], 'frame-light.json', { type: 'application/json' })
  await user.upload(fileInput(form), file)
  // 이름은 파일 이름에서 채운다.
  expect((within(form).getByLabelText('템플릿 이름') as HTMLInputElement).value).toBe('frame-light')
  await user.click(within(form).getByRole('button', { name: '업로드' }))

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

  const form = await screen.findByRole('form', { name: 'JSON 파일 업로드' })
  // 목록이 뜬 뒤에 올린다.
  await screen.findByText('project/frame-dark')
  const file = new File(['{"size":[10,10],"layers":[]}'], 'frame-dark.json', { type: 'application/json' })
  await user.upload(fileInput(form), file)
  await user.click(within(form).getByRole('button', { name: '업로드' }))

  await waitFor(() => expect(a.find('PUT', '/projects/demo/templates/frame-dark')).toHaveLength(1))
  const [put] = a.find('PUT', '/projects/demo/templates/frame-dark')
  expect(new Headers(put.init.headers).get('If-Match')).toBe('"v3"')
  expect(new Headers(put.init.headers).get('If-None-Match')).toBeNull()
  expect(await within(form).findByText('v4: project/frame-dark 템플릿을 업로드했습니다.')).toBeTruthy()
})

const PRESETS: PresetInfo[] = builtinPresets.list().map((p) => ({ ...p, builtin: true, usedBy: [] }))
const header = (call: Call, name: string) => new Headers(call.init.headers).get(name)
const body = (call: Call) => JSON.parse(String(call.init.body)) as unknown

function renderWithEditor() {
  return renderRoute('/p/demo/templates', '/p/:p/templates', <Templates />, {
    '/p/:p/templates/:name/edit': '프로젝트 편집기',
    '/p/:p/templates/builtin/:name/edit': '내장 편집기',
  })
}

test('templates list shows shot-level usage', async () => {
  fakeApi({ 'GET /projects/demo/templates': TEMPLATES, 'GET /projects/demo/outputs': [], 'GET /presets': PRESETS })
  renderTemplates()
  const frame = (await screen.findByText('project/frame-dark')).closest('article')!
  expect(within(frame).getByText('사용 중: appstore(home, list)')).toBeTruthy()
  // 「편집」 은 쓰는 첫 조합으로 연다.
  const edit = within(frame).getByRole('link', { name: 'project/frame-dark 편집' })
  expect(edit.getAttribute('href')).toBe('/p/demo/templates/frame-dark/edit?profile=appstore&shot=home')
  const banner = screen.getByText('builtin/banner-basic').closest('article')!
  // 내장 템플릿은 「복제 후 편집」 — 편집기가 먼저 복제를 묻는다.
  expect(within(banner).getByRole('link', { name: 'builtin/banner-basic 복제 후 편집' }).getAttribute('href')).toBe(
    '/p/demo/templates/builtin/banner-basic/edit?profile=readme-banner',
  )
  // 내장 템플릿은 지울 수 없다.
  expect(within(banner).queryByRole('button', { name: /삭제/ })).toBeNull()
})

test('delete in-use template shows users', async () => {
  const a = fakeApi({
    'GET /projects/demo/templates': TEMPLATES,
    'GET /projects/demo/outputs': [],
    'GET /presets': PRESETS,
    'DELETE /projects/demo/templates/frame-dark': () =>
      json(
        {
          error: { code: 'template_in_use', message: '쓰는 곳이 있다' },
          usedBy: [
            { profile: 'appstore', shots: ['home', 'list'] },
            { profile: 'og', shots: null },
          ],
        },
        409,
      ),
  })
  const user = userEvent.setup()
  renderTemplates()
  const frame = (await screen.findByText('project/frame-dark')).closest('article')!
  await user.click(within(frame).getByRole('button', { name: 'project/frame-dark 삭제' }))
  const dialog = screen.getByRole('alertdialog', { name: '‘project/frame-dark’ 템플릿을 삭제할까요?' })
  await user.click(within(dialog).getByRole('button', { name: '삭제' }))

  await waitFor(() => expect(a.find('DELETE', '/projects/demo/templates/frame-dark')).toHaveLength(1))
  expect(header(a.find('DELETE', '/projects/demo/templates/frame-dark')[0]!, 'If-Match')).toBe('"v3"')
  const alert = await within(dialog).findByRole('alert')
  expect(alert.textContent).toContain('사용 중인 템플릿은 삭제할 수 없습니다')
  // 서버가 알린 쓰는 곳을 그대로 보인다(목록의 것이 아니라).
  expect(within(alert).getByText('appstore(home, list)')).toBeTruthy()
  expect(within(alert).getByText('og')).toBeTruthy()
})

test('delete unused template removes it', async () => {
  const a = fakeApi({
    'GET /projects/demo/templates': TEMPLATES,
    'GET /projects/demo/outputs': [],
    'GET /presets': PRESETS,
    'DELETE /projects/demo/templates/frame-dark': () => new Response(null, { status: 204 }),
  })
  const user = userEvent.setup()
  renderTemplates()
  const frame = (await screen.findByText('project/frame-dark')).closest('article')!
  await user.click(within(frame).getByRole('button', { name: 'project/frame-dark 삭제' }))
  await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: '삭제' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(a.find('DELETE', '/projects/demo/templates/frame-dark')).toHaveLength(1)
  // 목록을 다시 부른다.
  expect(a.find('GET', '/projects/demo/templates').length).toBeGreaterThan(1)
})

test('duplicate builtin puts a project copy under a new name', async () => {
  const doc = { size: [1280, 320], layers: [{ type: 'rect', fill: '#000' }] }
  const a = fakeApi({
    'GET /projects/demo/templates': TEMPLATES,
    'GET /projects/demo/outputs': [],
    'GET /presets': PRESETS,
    'GET /templates/builtin/banner-basic': doc,
    'PUT /projects/demo/templates/banner': () => json({ version: 1, outputs: 0, queued: 0, unchanged: 0, failed: 0, removed: 0 }, 201),
  })
  const user = userEvent.setup()
  renderTemplates()
  const banner = (await screen.findByText('builtin/banner-basic')).closest('article')!
  await user.click(within(banner).getByRole('button', { name: 'builtin/banner-basic 복제' }))
  const dialog = screen.getByRole('dialog', { name: 'builtin/banner-basic 복제' })
  const input = within(dialog).getByLabelText('템플릿 이름')
  await user.clear(input)
  await user.type(input, 'banner')
  await user.click(within(dialog).getByRole('button', { name: '복제' }))

  await waitFor(() => expect(a.find('PUT', '/projects/demo/templates/banner')).toHaveLength(1))
  const [put] = a.find('PUT', '/projects/demo/templates/banner')
  expect(header(put!, 'If-None-Match')).toBe('*')
  expect(body(put!)).toEqual(doc)
  expect(await screen.findByText('템플릿을 복제했습니다: project/banner')).toBeTruthy()
})

test('duplicate onto a taken name says so', async () => {
  fakeApi({
    'GET /projects/demo/templates': TEMPLATES,
    'GET /projects/demo/outputs': [],
    'GET /presets': PRESETS,
    'GET /projects/demo/templates/frame-dark': { size: [10, 10], layers: [] },
    'PUT /projects/demo/templates/frame-dark': () =>
      json({ error: { code: 'precondition_failed', message: '이미 있다' }, version: 3 }, 412),
  })
  const user = userEvent.setup()
  renderTemplates()
  const frame = (await screen.findByText('project/frame-dark')).closest('article')!
  await user.click(within(frame).getByRole('button', { name: 'project/frame-dark 복제' }))
  const dialog = screen.getByRole('dialog')
  const input = within(dialog).getByLabelText('템플릿 이름')
  await user.clear(input)
  await user.type(input, 'frame-dark')
  await user.click(within(dialog).getByRole('button', { name: '복제' }))
  expect((await within(dialog).findByRole('alert')).textContent).toBe('이미 있는 이름입니다.')
})

test('new template creates an empty doc of the preset size and opens the editor', async () => {
  const a = fakeApi({
    'GET /projects/demo/templates': TEMPLATES,
    'GET /projects/demo/outputs': [],
    'GET /presets': PRESETS,
    'PUT /projects/demo/templates/hero': () => json({ version: 1, outputs: 0, queued: 0, unchanged: 0, failed: 0, removed: 0 }, 201),
  })
  const user = userEvent.setup()
  renderWithEditor()
  await screen.findByText('project/frame-dark')
  await user.click(screen.getByRole('button', { name: '새 템플릿' }))
  const form = screen.getByRole('dialog', { name: '새 템플릿' })
  await user.type(within(form).getByLabelText('템플릿 이름'), 'hero')
  const size = within(form).getByLabelText('크기') as HTMLSelectElement
  const option = within(size)
    .getAllByRole('option')
    .find((o) => o.textContent?.includes('2064×2752'))!
  await user.selectOptions(size, option)
  await user.click(within(form).getByRole('button', { name: '만들기' }))

  await waitFor(() => expect(a.find('PUT', '/projects/demo/templates/hero')).toHaveLength(1))
  const [put] = a.find('PUT', '/projects/demo/templates/hero')
  expect(header(put!, 'If-None-Match')).toBe('*')
  expect(body(put!)).toEqual({ size: [2064, 2752], layers: [] })
  expect(await screen.findByText('프로젝트 편집기')).toBeTruthy()
})

test('duplicate suggests a name that is still free', async () => {
  const copies = ['frame-dark-copy', 'frame-dark-copy-2'].map((name) => ({ ...TEMPLATES.find((x) => x.name === 'frame-dark')!, name }))
  fakeApi({ 'GET /projects/demo/templates': [...TEMPLATES, ...copies], 'GET /projects/demo/outputs': [], 'GET /presets': PRESETS })
  const user = userEvent.setup()
  renderTemplates()
  const frame = (await screen.findByText('project/frame-dark')).closest('article')!
  await user.click(within(frame).getByRole('button', { name: 'project/frame-dark 복제' }))
  expect((within(screen.getByRole('dialog')).getByLabelText('템플릿 이름') as HTMLInputElement).value).toBe('frame-dark-copy-3')
})
