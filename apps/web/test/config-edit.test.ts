import { applyProfileEdit, removeProfile, renameProfile, setLocales } from '../src/config/edit.ts'

const DOC = {
  locales: ['ko', 'en'],
  defaultLocale: 'ko',
  future: { keep: true },
  profiles: {
    og: { preset: 'web/og', background: '#000', mystery: [1, 2] },
    favicon: { preset: 'favicon' },
  },
}

test('applyProfileEdit keeps unknown fields', () => {
  const before = structuredClone(DOC)
  const next = applyProfileEdit(DOC, 'og', { background: '#fff', template: 'project/card', mystery2: undefined }) as typeof DOC

  expect(next.profiles.og).toEqual({ preset: 'web/og', background: '#fff', mystery: [1, 2], template: 'project/card' })
  expect(next.future).toEqual({ keep: true })
  expect(next.profiles.favicon).toBe(DOC.profiles.favicon)
  // 원본 문서는 그대로다(React 상태로 쓴다).
  expect(DOC).toEqual(before)
})

test('applyProfileEdit removes fields set to undefined and creates missing profiles', () => {
  const cleared = applyProfileEdit(DOC, 'og', { background: undefined }) as typeof DOC
  expect(cleared.profiles.og).toEqual({ preset: 'web/og', mystery: [1, 2] })

  const added = applyProfileEdit(DOC, 'logo', { preset: 'logo' }) as { profiles: Record<string, unknown> }
  expect(Object.keys(added.profiles)).toEqual(['og', 'favicon', 'logo'])
  expect(added.profiles.logo).toEqual({ preset: 'logo' })

  // 모양이 어긋난 문서(JSON 보기에서 고친 것)도 던지지 않는다.
  expect(applyProfileEdit(null, 'a', { preset: 'logo' })).toEqual({ profiles: { a: { preset: 'logo' } } })
})

test('renameProfile keeps order and content, removeProfile drops one', () => {
  const renamed = renameProfile(DOC, 'og', 'og-card') as { profiles: Record<string, unknown> }
  expect(Object.keys(renamed.profiles)).toEqual(['og-card', 'favicon'])
  expect(renamed.profiles['og-card']).toBe(DOC.profiles.og)

  const removed = removeProfile(DOC, 'og') as { profiles: Record<string, unknown>; future: unknown }
  expect(Object.keys(removed.profiles)).toEqual(['favicon'])
  expect(removed.future).toEqual({ keep: true })
})

test('setLocales replaces the list and default only', () => {
  const next = setLocales(DOC, ['ko', 'en', 'ja'], 'en') as typeof DOC
  expect(next.locales).toEqual(['ko', 'en', 'ja'])
  expect(next.defaultLocale).toBe('en')
  expect(next.profiles).toBe(DOC.profiles)
  expect(next.future).toEqual({ keep: true })
})
