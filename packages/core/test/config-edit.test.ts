import { missingInputs, setShotSource, setTextValue, templateReferences, templateUsers } from '../src/config-edit.ts'
import type { ProjectConfig } from '../src/project-config.ts'
import { builtinPresets } from '../src/presets/data.ts'
import type { TemplateDoc } from '../src/template/schema.ts'
import { builtinTemplates } from '../src/template/builtin.ts'

function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object') {
    for (const v of Object.values(o)) deepFreeze(v)
    Object.freeze(o)
  }
  return o
}

const base = (): ProjectConfig =>
  deepFreeze({
    locales: ['ko', 'en', 'ja'],
    defaultLocale: 'ko',
    profiles: {
      store: {
        preset: 'appstore',
        locales: ['ko', 'en'],
        template: 'project/frame',
        vars: { title: '공통 제목', sub: { ko: '부제', en: 'Sub' } },
        shots: [
          { id: 'home', vars: { body: { ko: '본문', en: 'Body' } } },
          { id: 'list', sources: { screen: 'screen-list' } },
        ],
      },
      og: { preset: 'web/og', vars: { title: { ko: '오지', en: 'OG' } } },
    },
  })

describe('setTextValue', () => {
  it('setTextValue forks shared value into the shot only', () => {
    const before = base()
    const after = setTextValue(before, { profile: 'store', shot: 'home', locale: 'en', var: 'sub', value: 'New sub' })
    const store = after.profiles.store!
    expect(store.shots![0]!.vars).toEqual({ body: { ko: '본문', en: 'Body' }, sub: { ko: '부제', en: 'New sub' } })
    // 다른 장과 공유 값은 그대로
    expect(store.shots![1]).toEqual(before.profiles.store!.shots![1])
    expect(store.vars).toEqual(before.profiles.store!.vars)
    // 입력은 그대로(얼려 둔 객체를 고쳤다면 위에서 이미 던졌다)
    expect(before.profiles.store!.shots![0]!.vars).toEqual({ body: { ko: '본문', en: 'Body' } })
    expect(after).not.toBe(before)
  })

  it('setTextValue expands common string to all profile locales', () => {
    const after = setTextValue(base(), { profile: 'store', shot: 'list', locale: 'en', var: 'title', value: 'Title' })
    // 프로필 locales(ko, en)로 펼친다 — 프로젝트의 ja 는 넣지 않는다
    expect(after.profiles.store!.shots![1]!.vars).toEqual({ title: { ko: '공통 제목', en: 'Title' } })
    expect(after.profiles.store!.vars!.title).toBe('공통 제목')

    const noProfileLocales = deepFreeze({ ...base(), profiles: { og: { preset: 'web/og', vars: { title: 'T' } } } })
    const og = setTextValue(noProfileLocales, { profile: 'og', locale: 'ja', var: 'title', value: 'タイトル' })
    expect(og.profiles.og!.vars!.title).toEqual({ ko: 'T', en: 'T', ja: 'タイトル' })
  })

  it('setTextValue on profile without shots writes profile vars', () => {
    const before = base()
    const after = setTextValue(before, { profile: 'og', locale: 'en', var: 'title', value: 'New OG' })
    expect(after.profiles.og!.vars).toEqual({ title: { ko: '오지', en: 'New OG' } })
    expect(after.profiles.store).toBe(before.profiles.store)
    const added = setTextValue(before, { profile: 'og', locale: 'ko', var: 'tagline', value: '새 문구' })
    expect(added.profiles.og!.vars!.tagline).toEqual({ ko: '새 문구' })
  })

  it('setTextValue needs a known shot on a profile with shots', () => {
    expect(() => setTextValue(base(), { profile: 'store', locale: 'en', var: 'title', value: 'x' })).toThrow()
    expect(() => setTextValue(base(), { profile: 'store', shot: 'nope', locale: 'en', var: 'title', value: 'x' })).toThrow()
    expect(() => setTextValue(base(), { profile: 'nope', locale: 'en', var: 'title', value: 'x' })).toThrow()
  })
})

describe('setShotSource', () => {
  it('setShotSource adds slot-shot mapping once', () => {
    const before = base()
    const first = setShotSource(before, { profile: 'store', shot: 'home', slot: 'screen' })
    expect(first.sourceName).toBe('screen-home')
    expect(first.config.profiles.store!.shots![0]!.sources).toEqual({ screen: 'screen-home' })
    expect(before.profiles.store!.shots![0]!.sources).toBeUndefined()

    const second = setShotSource(first.config, { profile: 'store', shot: 'home', slot: 'screen' })
    expect(second.sourceName).toBe('screen-home')
    expect(second.config).toBe(first.config)

    // 이미 매핑이 있는 장은 그 이름을 돌려준다
    const existing = setShotSource(before, { profile: 'store', shot: 'list', slot: 'screen' })
    expect(existing).toEqual({ config: before, sourceName: 'screen-list' })
  })
})

const FRAME: TemplateDoc = {
  size: [100, 100],
  layers: [
    { type: 'image', slot: 'screen' },
    { type: 'text', var: 'title', x: 0, y: 0, w: 10, h: 10, font: { family: 'x' }, size: 10, color: '#000' },
  ],
} as TemplateDoc

const WITH_BADGE: TemplateDoc = {
  ...FRAME,
  layers: [...FRAME.layers, { type: 'text', var: 'badge', x: 0, y: 0, w: 10, h: 10, font: { family: 'x' }, size: 10, color: '#000' }],
} as TemplateDoc

describe('missingInputs', () => {
  it('missingInputs lists combos lacking a new var', () => {
    const config: ProjectConfig = {
      locales: ['ko', 'en'],
      defaultLocale: 'ko',
      profiles: {
        store: {
          preset: 'appstore',
          devices: ['iphone-6.9'],
          template: 'project/frame',
          vars: { title: { ko: '제목', en: 'Title' } },
          shots: [
            { id: 'home', vars: { badge: { ko: '새' } } },
            { id: 'list', sources: { screen: 'screen-list' } },
          ],
        },
        other: { preset: 'web/og', vars: { title: 'x' } },
      },
    }
    const sources = { screen: { ko: 'h1' }, 'screen-list': { en: 'h2' } }
    const ctx = { presets: builtinPresets, templates: { ...builtinTemplates, 'project/frame': WITH_BADGE }, sources }
    expect(missingInputs(config, ctx, 'project/frame')).toEqual([
      // home: ko 는 다 있다. en 은 badge 가 없고 screen 은 기본 언어(ko) 판으로 내려가므로 빠진 것이 아니다.
      { profile: 'store', shot: 'home', locale: 'en', device: 'iphone-6.9', vars: ['badge'], slots: [] },
      // list: badge 는 두 언어 모두 없다. screen 자리(원본 screen-list)는 en 판만 있어 ko 에서 빠진다. 자리는 템플릿 자리 이름으로 적는다.
      { profile: 'store', shot: 'list', locale: 'ko', device: 'iphone-6.9', vars: ['badge'], slots: ['screen'] },
      { profile: 'store', shot: 'list', locale: 'en', device: 'iphone-6.9', vars: ['badge'], slots: [] },
    ])
    // 장이 없는 프로필은 shot null, 기기 축이 없는 프리셋은 device null
    expect(missingInputs(config, ctx, 'builtin/og-basic')).toEqual([
      { profile: 'other', shot: null, locale: 'ko', device: null, vars: [], slots: ['logo'] },
      { profile: 'other', shot: null, locale: 'en', device: null, vars: [], slots: ['logo'] },
    ])
    expect(missingInputs(config, { ...ctx, sources: { ...sources, logo: { '*': 'h3' } } }, 'builtin/og-basic')).toEqual([])
    expect(missingInputs(config, ctx, 'project/unknown')).toEqual([])
  })

  it('missingInputs lists declared vars the template does not use when they lack the locale', () => {
    // 전개는 선언된 언어별 변수가 그 언어 값이 없으면 템플릿이 쓰지 않아도 실패한다(R15) — 빈 조합 목록도 같아야 한다.
    const config: ProjectConfig = {
      locales: ['ko', 'en'],
      defaultLocale: 'ko',
      profiles: {
        store: {
          preset: 'appstore',
          devices: ['iphone-6.9'],
          template: 'project/frame',
          vars: { title: { ko: '제목', en: 'Title' }, unused: { ko: '안 씀' } },
        },
      },
    }
    const ctx = { presets: builtinPresets, templates: { ...builtinTemplates, 'project/frame': FRAME }, sources: { screen: { ko: 'h1' } } }
    expect(missingInputs(config, ctx, 'project/frame')).toEqual([
      { profile: 'store', shot: null, locale: 'en', device: 'iphone-6.9', vars: ['unused'], slots: [] },
    ])
  })
})

describe('templateUsers', () => {
  it('templateUsers groups by profile with shot ids', () => {
    const config: ProjectConfig = {
      locales: ['en'],
      defaultLocale: 'en',
      profiles: {
        b: {
          preset: 'appstore',
          template: 'project/frame',
          shots: [{ id: 'one' }, { id: 'two', template: 'project/other' }, { id: 'three' }],
        },
        a: { preset: 'web/og', template: 'project/frame' },
        c: { preset: 'appstore', shots: [{ id: 'x', template: 'project/frame' }] },
        d: { preset: 'web/og' },
        fav: { preset: 'favicon', template: 'project/frame' },
        lost: { preset: 'nope', template: 'project/frame' },
      },
    }
    expect(templateUsers(config, builtinPresets, 'project/frame')).toEqual([
      { profile: 'a', shots: null },
      { profile: 'b', shots: ['one', 'three'] },
      { profile: 'c', shots: ['x'] },
    ])
    expect(templateUsers(config, builtinPresets, 'project/other')).toEqual([{ profile: 'b', shots: ['two'] }])
    expect(templateUsers(config, builtinPresets, 'builtin/appstore-frame')).toEqual([])
    expect(templateUsers(config, builtinPresets, 'builtin/og-basic')).toEqual([{ profile: 'd', shots: null }])
  })
})

describe('templateReferences', () => {
  it('counts raw references regardless of preset kind', () => {
    const config: ProjectConfig = {
      locales: ['en'],
      defaultLocale: 'en',
      profiles: {
        icon: { preset: 'favicon', template: 'project/x' },
        unknown: { preset: 'nope', template: 'project/x' },
        shots: { preset: 'appstore', template: 'project/x', shots: [{ id: 'a' }, { id: 'b', template: 'project/y' }] },
        overridden: { preset: 'appstore', template: 'project/x', shots: [{ id: 'a', template: 'project/y' }] },
        other: { preset: 'web/og', template: 'project/y' },
      },
    }
    expect(templateReferences(config, 'project/x')).toEqual([
      { profile: 'icon', shots: null },
      { profile: 'overridden', shots: null },
      { profile: 'shots', shots: ['a'] },
      { profile: 'unknown', shots: null },
    ])
    expect(templateReferences(config, 'project/z')).toEqual([])
  })
})
