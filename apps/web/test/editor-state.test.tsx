import { setTextValue, type ProjectConfig, type TemplateDoc } from '@mintage/core/light'
import { act, renderHook } from '@testing-library/react'

import { HISTORY_LIMIT, setTemplateAt, useEditor, type EditorInit } from '../src/editor/state.ts'
import { fakeApi, json, type Call } from './fake-api.tsx'

afterEach(() => vi.unstubAllGlobals())

const TEMPLATE: TemplateDoc = {
  size: [1290, 2796],
  layers: [
    { type: 'rect', fill: '#0F172A' },
    { type: 'text', var: 'title', x: 80, y: 120, font: 'Pretendard', size: 96 },
  ],
}

const CONFIG: ProjectConfig = {
  locales: ['ko', 'en'],
  defaultLocale: 'ko',
  profiles: {
    appstore: {
      preset: 'appstore',
      template: 'project/frame',
      vars: { title: { ko: '공유', en: 'Shared' } },
      shots: [{ id: 'home' }, { id: 'list' }],
    },
  },
}

const INIT: EditorInit = {
  template: TEMPLATE,
  templateVersion: 3,
  config: CONFIG,
  configVersion: 7,
  combo: { profile: 'appstore', shot: 'home', locale: 'ko', device: 'iphone-6.9' },
}

const header = (call: Call, name: string) => new Headers(call.init.headers).get(name)
const body = (call: Call) => JSON.parse(String(call.init.body)) as unknown

function setup(init: EditorInit = INIT) {
  return renderHook(() => useEditor({ project: 'demo', name: 'frame', init }))
}

/** 첫 레이어의 x 를 바꾸는 템플릿 변경. */
const moveTo =
  (x: number) =>
  <S extends { template: TemplateDoc }>(s: S): S => ({
    ...s,
    template: { ...s.template, layers: s.template.layers.map((l, i) => (i === 0 ? { ...l, x } : l)) as TemplateDoc['layers'] },
  })

test('undo redo keeps 100 steps', () => {
  const { result } = setup()
  for (let x = 1; x <= HISTORY_LIMIT + 5; x++) act(() => result.current.apply((s) => moveTo(x)(s), `move ${x}`))
  expect(HISTORY_LIMIT).toBe(100)
  expect(result.current.undoLabel).toBe('move 105')

  for (let i = 0; i < HISTORY_LIMIT; i++) act(() => result.current.undo())
  // 가장 오래된 5단계는 기록에서 밀려났다 — 첫 변경 전 문서까지는 돌아가지 못한다.
  expect(result.current.canUndo).toBe(false)
  expect((result.current.state.template.layers[0] as { x?: number }).x).toBe(5)
  act(() => result.current.undo())
  expect((result.current.state.template.layers[0] as { x?: number }).x).toBe(5)

  for (let i = 0; i < HISTORY_LIMIT; i++) act(() => result.current.redo())
  expect(result.current.canRedo).toBe(false)
  expect((result.current.state.template.layers[0] as { x?: number }).x).toBe(105)

  // 새 변경은 다시 하기를 걷는다.
  act(() => result.current.undo())
  act(() => result.current.apply((s) => moveTo(1)(s), 'move again'))
  expect(result.current.canRedo).toBe(false)
})

test('changes with the same merge key make one undo step', () => {
  const { result } = setup()
  act(() => result.current.apply((s) => moveTo(1)(s), 'move'))
  for (const x of [10, 11, 12]) act(() => result.current.apply((s) => moveTo(x)(s), 'typing', 'session-a'))
  expect(result.current.undoLabel).toBe('typing')
  act(() => result.current.undo())
  expect((result.current.state.template.layers[0] as { x?: number }).x).toBe(1)
  expect(result.current.undoLabel).toBe('move')

  // 되돌린 뒤의 같은 키는 새 단계다. 다른 키도 새 단계다.
  act(() => result.current.apply((s) => moveTo(20)(s), 'typing', 'session-a'))
  act(() => result.current.apply((s) => moveTo(30)(s), 'typing', 'session-b'))
  act(() => result.current.undo())
  expect((result.current.state.template.layers[0] as { x?: number }).x).toBe(20)
})

test('text change marks config dirty only', () => {
  const { result } = setup()
  act(() =>
    result.current.apply(
      (s) => ({ ...s, config: setTextValue(s.config, { profile: 'appstore', shot: 'home', locale: 'ko', var: 'title', value: '홈' }) }),
      '문구',
    ),
  )
  expect(result.current.state.dirty).toEqual({ template: false, config: true })
  expect(result.current.state.template).toBe(TEMPLATE)
  // 입력 설정은 그대로다(새 객체로만 바뀐다).
  expect(CONFIG.profiles.appstore!.shots![0]!.vars).toBeUndefined()

  // 되돌리면 불러온 판과 같아져 깨끗해진다.
  act(() => result.current.undo())
  expect(result.current.state.dirty).toEqual({ template: false, config: false })
})

test('layer change marks template dirty only', () => {
  const { result } = setup()
  act(() => result.current.apply((s) => moveTo(40)(s), '이동'))
  expect(result.current.state.dirty).toEqual({ template: true, config: false })
  expect(result.current.state.config).toBe(CONFIG)

  // 선택만 바꾸면 기록에 남지 않는다.
  act(() => result.current.apply((s) => ({ ...s, selection: [1] }), '선택'))
  expect(result.current.state.selection).toEqual([1])
  expect(result.current.undoLabel).toBe('이동')
})

test('save sends template then config with if-match', async () => {
  const a = fakeApi({
    'PUT /projects/demo/templates/frame': { version: 4, outputs: 2, queued: 2, unchanged: 0, failed: 0, removed: 0 },
    'PUT /projects/demo/config': { version: 8, outputs: 2, queued: 1, unchanged: 1, failed: 0, removed: 0 },
  })
  const { result } = setup()
  act(() => result.current.apply((s) => moveTo(40)(s), '이동'))
  act(() =>
    result.current.apply(
      (s) => ({ ...s, config: setTextValue(s.config, { profile: 'appstore', shot: 'home', locale: 'ko', var: 'title', value: '홈' }) }),
      '문구',
    ),
  )

  let saved: Awaited<ReturnType<typeof result.current.save>> | undefined
  await act(async () => {
    saved = await result.current.save()
  })
  expect(saved).toEqual({ template: 'saved', config: 'saved' })

  const puts = a.calls.filter((c) => c.method === 'PUT')
  expect(puts.map((c) => c.path)).toEqual(['/projects/demo/templates/frame', '/projects/demo/config'])
  expect(header(puts[0]!, 'If-Match')).toBe('"v3"')
  expect(header(puts[1]!, 'If-Match')).toBe('"v7"')
  expect(body(puts[0]!)).toEqual(result.current.state.template)
  expect(body(puts[1]!)).toEqual(result.current.state.config)

  expect(result.current.state.templateVersion).toBe(4)
  expect(result.current.state.configVersion).toBe(8)
  expect(result.current.state.dirty).toEqual({ template: false, config: false })
  // 저장은 기록과 무관하다 — 되돌리기는 남고, 되돌려도 판 번호는 저장한 판이다.
  act(() => result.current.undo())
  expect(result.current.state.configVersion).toBe(8)
  expect(result.current.state.dirty.config).toBe(true)
})

test('save skips what did not change', async () => {
  const a = fakeApi({ 'PUT /projects/demo/templates/frame': { version: 4, outputs: 0, queued: 0, unchanged: 0, failed: 0, removed: 0 } })
  const { result } = setup()
  act(() => result.current.apply((s) => moveTo(40)(s), '이동'))
  let saved: Awaited<ReturnType<typeof result.current.save>> | undefined
  await act(async () => {
    saved = await result.current.save()
  })
  expect(saved).toEqual({ template: 'saved', config: 'skipped' })
  expect(a.find('PUT', '/projects/demo/config')).toHaveLength(0)
})

test('partial save keeps config edits and reports what saved', async () => {
  const a = fakeApi({
    'PUT /projects/demo/templates/frame': { version: 4, outputs: 2, queued: 2, unchanged: 0, failed: 0, removed: 0 },
    'PUT /projects/demo/config': () => json({ error: { code: 'version_conflict', message: '설정 버전이 다릅니다' }, version: 9 }, 412),
  })
  const { result } = setup()
  act(() => result.current.apply((s) => moveTo(40)(s), '이동'))
  act(() =>
    result.current.apply(
      (s) => ({ ...s, config: setTextValue(s.config, { profile: 'appstore', shot: 'home', locale: 'ko', var: 'title', value: '홈' }) }),
      '문구',
    ),
  )
  const edited = result.current.state.config

  let saved: Awaited<ReturnType<typeof result.current.save>> | undefined
  await act(async () => {
    saved = await result.current.save()
  })
  expect(saved?.template).toBe('saved')
  expect(saved?.config).toBe('conflict')
  expect(a.calls.filter((c) => c.method === 'PUT')).toHaveLength(2)
  // 템플릿은 저장됐고 설정 편집은 그대로 남아 다시 시도할 수 있다.
  expect(result.current.state.dirty).toEqual({ template: false, config: true })
  expect(result.current.state.config).toBe(edited)
  expect(result.current.state.configVersion).toBe(7)
  expect(result.current.conflicts).toEqual({ config: 9 })

  // 내 것으로 계속하면 서버 판 위에 놓여 다음 저장은 그 판을 보낸다.
  act(() => result.current.rebase('config', { doc: CONFIG, version: 9 }, 'mine'))
  expect(result.current.conflicts).toEqual({})
  expect(result.current.state.config).toBe(edited)
  a.calls.length = 0
  await act(async () => {
    await result.current.save()
  })
  const [put] = a.find('PUT', '/projects/demo/config')
  expect(header(put!, 'If-Match')).toBe('"v9"')
  // 이미 저장한 템플릿은 다시 보내지 않는다.
  expect(a.find('PUT', '/projects/demo/templates/frame')).toHaveLength(0)
})

test('template 412 keeps edits and the server version can replace them', async () => {
  fakeApi({
    'PUT /projects/demo/templates/frame': () =>
      json({ error: { code: 'version_conflict', message: '템플릿 버전이 다릅니다' }, version: 5 }, 412),
  })
  const { result } = setup()
  act(() => result.current.apply((s) => moveTo(40)(s), '이동'))
  const mine = result.current.state.template
  let saved: Awaited<ReturnType<typeof result.current.save>> | undefined
  await act(async () => {
    saved = await result.current.save()
  })
  expect(saved).toMatchObject({ template: 'conflict', config: 'skipped' })
  expect(result.current.state.template).toBe(mine)
  expect(result.current.conflicts).toEqual({ template: 5 })

  const server: TemplateDoc = { size: [1290, 2796], layers: [] }
  act(() => result.current.rebase('template', { doc: server, version: 5 }, 'server'))
  expect(result.current.state.template).toBe(server)
  expect(result.current.state.templateVersion).toBe(5)
  expect(result.current.state.dirty.template).toBe(false)
  // 서버 판으로 바꾼 것도 되돌릴 수 있다.
  act(() => result.current.undo())
  expect(result.current.state.template).toBe(mine)
})

test('a template without a version is created with if-none-match', async () => {
  const a = fakeApi({ 'PUT /projects/demo/templates/frame': { version: 1, outputs: 0, queued: 0, unchanged: 0, failed: 0, removed: 0 } })
  const { result } = setup({ ...INIT, templateVersion: null })
  act(() => result.current.apply((s) => moveTo(40)(s), '이동'))
  await act(async () => {
    await result.current.save()
  })
  const [put] = a.find('PUT', '/projects/demo/templates/frame')
  expect(header(put!, 'If-None-Match')).toBe('*')
  expect(header(put!, 'If-Match')).toBeNull()
})

test('a config draft handed over starts dirty', () => {
  const draft = setTemplateAt(CONFIG, { profile: 'appstore', shot: 'list' }, 'project/frame-copy')
  const { result } = setup({ ...INIT, config: draft, savedConfig: CONFIG })
  expect(result.current.state.dirty).toEqual({ template: false, config: true })
  expect(draft.profiles.appstore!.shots).toEqual([{ id: 'home' }, { id: 'list', template: 'project/frame-copy' }])
  // 장이 없으면 프로필의 template 을 바꾼다.
  const og = setTemplateAt({ ...CONFIG, profiles: { og: { preset: 'web/og' } } }, { profile: 'og' }, 'project/card')
  expect(og.profiles.og).toEqual({ preset: 'web/og', template: 'project/card' })
})

test('setCombo changes the combo without an undo step', () => {
  const { result } = setup()
  act(() => result.current.setCombo({ profile: 'appstore', shot: 'list', locale: 'en', device: 'iphone-6.9' }))
  expect(result.current.state.combo).toEqual({ profile: 'appstore', shot: 'list', locale: 'en', device: 'iphone-6.9' })
  expect(result.current.canUndo).toBe(false)
})

test('template failure skips the config save and keeps both edits', async () => {
  const a = fakeApi({
    'PUT /projects/demo/templates/frame': () =>
      json({ error: { code: 'version_conflict', message: '템플릿 버전이 다릅니다' }, version: 5 }, 412),
    'PUT /projects/demo/config': { version: 8, outputs: 0, queued: 0, unchanged: 0, failed: 0, removed: 0 },
  })
  const { result } = setup()
  act(() => result.current.apply((s) => moveTo(40)(s), '이동'))
  act(() =>
    result.current.apply(
      (s) => ({ ...s, config: setTextValue(s.config, { profile: 'appstore', shot: 'home', locale: 'ko', var: 'title', value: '홈' }) }),
      '문구',
    ),
  )
  let saved: Awaited<ReturnType<typeof result.current.save>> | undefined
  await act(async () => {
    saved = await result.current.save()
  })
  // 설정이 방금 바꾼(또는 복제한) 템플릿을 가리킬 수 있어 템플릿이 저장되지 않으면 설정도 보내지 않는다.
  expect(saved).toMatchObject({ template: 'conflict', config: 'skipped' })
  expect(a.find('PUT', '/projects/demo/config')).toHaveLength(0)
  expect(result.current.state.dirty).toEqual({ template: true, config: true })
  expect(result.current.state.configVersion).toBe(7)
  expect(result.current.conflicts).toEqual({ template: 5 })
})
