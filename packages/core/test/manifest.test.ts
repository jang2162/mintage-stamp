import example from './fixtures/manifest.example.json' with { type: 'json' }
import { ManifestError, parseManifest } from '../src/manifest.ts'
import { builtinPresets } from '../src/presets/data.ts'

const registry = builtinPresets

function variant(edit: (m: any) => void): unknown {
  const m = structuredClone(example) as any
  edit(m)
  return m
}

function issuesOf(json: unknown) {
  try {
    parseManifest(json, registry)
  } catch (e) {
    expect(e).toBeInstanceOf(ManifestError)
    return (e as ManifestError).issues
  }
  throw new Error('expected ManifestError')
}

describe('parseManifest', () => {
  it('parses the spec example', () => {
    const m = parseManifest(example, registry)
    expect(m.defaultLocale).toBe('ko')
    expect(m.locales).toEqual(['ko', 'en'])
  })

  it('requires {locale} when profile emits several locales', () => {
    const issues = issuesOf(variant((m) => (m.profiles.appstore.out = 'fastlane/{device}-{shot}.png')))
    expect(issues[0].path).toBe('profiles.appstore.out')
    expect(issues[0].message).toContain('{locale}')
  })

  it('requires {device}', () => {
    const issues = issuesOf(variant((m) => (m.profiles.appstore.out = 'f/{locale}/{shot}.png')))
    expect(issues[0].path).toBe('profiles.appstore.out')
    expect(issues[0].message).toContain('{device}')
  })

  it('requires {device} when devices is omitted and the preset has several', () => {
    const issues = issuesOf(
      variant((m) => {
        delete m.profiles.appstore.devices
        m.profiles.appstore.out = 'f/{locale}/{shot}.png'
      }),
    )
    expect(issues[0].path).toBe('profiles.appstore.out')
    expect(issues[0].message).toContain('{device}')
  })

  it('requires {shot}', () => {
    const issues = issuesOf(variant((m) => (m.profiles.appstore.out = 'f/{locale}/{device}.png')))
    expect(issues[0].path).toBe('profiles.appstore.out')
    expect(issues[0].message).toContain('{shot}')
  })

  it('rejects unknown source slot', () => {
    const issues = issuesOf(variant((m) => (m.profiles.appstore.shots[0].sources.screen = 'nope')))
    expect(issues[0].path).toBe('profiles.appstore.shots.0.sources.screen')
  })

  it('rejects profile locales outside manifest locales', () => {
    const issues = issuesOf(variant((m) => (m.profiles['readme-banner'].locales = ['en', 'ja'])))
    expect(issues[0].path).toBe('profiles.readme-banner.locales.1')
  })

  it('rejects unknown preset and unknown device', () => {
    expect(issuesOf(variant((m) => (m.profiles.favicon.preset = 'zzz')))[0].path).toBe('profiles.favicon.preset')
    expect(issuesOf(variant((m) => (m.profiles.appstore.devices = ['iphone-6.9', 'tv'])))[0].path).toBe('profiles.appstore.devices.1')
  })

  it('rejects Object.prototype names as slot or device', () => {
    expect(issuesOf(variant((m) => (m.profiles.appstore.shots[0].sources.screen = 'constructor')))[0].path).toBe(
      'profiles.appstore.shots.0.sources.screen',
    )
    expect(issuesOf(variant((m) => (m.profiles.appstore.devices = ['iphone-6.9', 'toString'])))[0].path).toBe('profiles.appstore.devices.1')
  })

  it('rejects bad project, defaultLocale and shot ids', () => {
    expect(issuesOf(variant((m) => (m.project = 'Bad_Name')))[0].path).toBe('project')
    expect(issuesOf(variant((m) => (m.defaultLocale = 'ja')))[0].path).toBe('defaultLocale')
    expect(issuesOf(variant((m) => (m.profiles.appstore.shots[1].id = 'home')))[0].path).toBe('profiles.appstore.shots.1.id')
    expect(issuesOf(variant((m) => (m.profiles.appstore.shots[0].id = 'Home')))[0].path).toBe('profiles.appstore.shots.0.id')
  })

  it('reports all problems at once', () => {
    const issues = issuesOf(
      variant((m) => {
        m.profiles.appstore.out = 'x.png'
        m.profiles.appstore.shots[0].sources.screen = 'nope'
      }),
    )
    expect(issues.length).toBeGreaterThanOrEqual(2)
  })

  it("locales default to ['en']", () => {
    const m = parseManifest({ server: 's', project: 'p', sources: {}, profiles: {} }, registry)
    expect(m.locales).toEqual(['en'])
    expect(m.defaultLocale).toBe('en')
  })
})
