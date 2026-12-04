import example from './fixtures/project-config.example.json' with { type: 'json' }
import { ConfigError, parseProjectConfig } from '../src/project-config.ts'
import { builtinPresets } from '../src/presets/data.ts'
import { BAD_COLORS } from './colors.ts'

const registry = builtinPresets
const opts = { templateNames: [] as string[] }

function variant(edit: (m: any) => void): unknown {
  const m = structuredClone(example) as any
  edit(m)
  return m
}

function issuesOf(json: unknown, o = opts) {
  try {
    parseProjectConfig(json, registry, o)
  } catch (e) {
    expect(e).toBeInstanceOf(ConfigError)
    return (e as ConfigError).issues
  }
  throw new Error('expected ConfigError')
}

describe('parseProjectConfig', () => {
  it('parses the spec example', () => {
    const c = parseProjectConfig(example, registry, opts)
    expect(c.defaultLocale).toBe('ko')
    expect(c.locales).toEqual(['ko', 'en'])
    expect(Object.keys(c.profiles)).toEqual(['readme-banner', 'favicon', 'appstore'])
  })

  it('project config rejects invalid profile name', () => {
    for (const bad of ['bad name', 'a/b', '-x', '']) {
      const issues = issuesOf(variant((m) => (m.profiles[bad] = { preset: 'favicon' })))
      expect(issues.map((i) => i.path)).toEqual([`profiles.${bad}`])
    }
    expect(() =>
      parseProjectConfig(
        variant((m) => (m.profiles['hero.v2_x'] = { preset: 'favicon' })),
        registry,
        opts,
      ),
    ).not.toThrow()
  })

  it('project config rejects out key', () => {
    const issues = issuesOf(variant((m) => (m.profiles['readme-banner'].out = 'docs/images/banner.png')))
    expect(issues).toEqual([{ path: 'profiles.readme-banner', message: '알 수 없는 키입니다: out' }])
  })

  it('rejects repo-side top-level keys', () => {
    for (const key of ['server', 'project', 'capture', 'sources', 'templates', '$schema']) {
      expect(issuesOf(variant((m) => (m[key] = 'x')))[0]!.path).toBe('')
    }
  })

  it('project template must exist in templateNames', () => {
    const json = variant((m) => (m.profiles['readme-banner'].template = 'project/card'))
    expect(issuesOf(json).map((i) => i.path)).toEqual(['profiles.readme-banner.template'])
    expect(issuesOf(json, { templateNames: ['other'] }).map((i) => i.path)).toEqual(['profiles.readme-banner.template'])
    expect(parseProjectConfig(json, registry, { templateNames: ['card'] }).profiles['readme-banner']!.template).toBe('project/card')
  })

  it('shot template must exist', () => {
    const json = variant((m) => (m.profiles.appstore.shots[1].template = 'project/alt'))
    expect(issuesOf(json).map((i) => i.path)).toEqual(['profiles.appstore.shots.1.template'])
    const bad = variant((m) => (m.profiles.appstore.shots[0].template = 'project/bad name'))
    expect(issuesOf(bad, { templateNames: ['bad name'] }).map((i) => i.path)).toEqual(['profiles.appstore.shots.0.template'])
    const c = parseProjectConfig(json, registry, { templateNames: ['alt'] })
    expect(c.profiles.appstore!.shots![1]!.template).toBe('project/alt')
    expect(
      parseProjectConfig(
        variant((m) => (m.profiles.appstore.shots[0].template = 'builtin/appstore-frame')),
        registry,
        opts,
      ),
    ).toBeTruthy()
  })

  it('project template names follow SLOT_PATTERN (R21)', () => {
    const tmpl = issuesOf(
      variant((m) => (m.profiles['readme-banner'].template = 'project/bad name')),
      { templateNames: ['bad name'] },
    )
    expect(tmpl.map((i) => i.path)).toEqual(['profiles.readme-banner.template'])
    const ok = variant((m) => (m.profiles['readme-banner'].template = 'project/hero.v2'))
    expect(parseProjectConfig(ok, registry, { templateNames: ['hero.v2'] }).profiles['readme-banner']!.template).toBe('project/hero.v2')
  })

  it('source references follow SLOT_PATTERN', () => {
    const issues = issuesOf(variant((m) => (m.profiles.appstore.shots[0].sources.screen = 'bad name')))
    expect(issues.map((i) => i.path)).toEqual(['profiles.appstore.shots.0.sources.screen'])
    expect(issuesOf(variant((m) => (m.profiles.favicon.sources.icon = '-x')))[0]!.path).toBe('profiles.favicon.sources.icon')
  })

  it('source references need not be declared anywhere', () => {
    const json = variant((m) => (m.profiles.appstore.shots[0].sources.screen = 'never-uploaded'))
    expect(() => parseProjectConfig(json, registry, opts)).not.toThrow()
  })

  it('rejects profile locales outside project locales', () => {
    const issues = issuesOf(variant((m) => (m.profiles['readme-banner'].locales = ['en', 'ja'])))
    expect(issues[0]!.path).toBe('profiles.readme-banner.locales.1')
  })

  it('rejects unknown preset and unknown device', () => {
    expect(issuesOf(variant((m) => (m.profiles.favicon.preset = 'zzz')))[0]!.path).toBe('profiles.favicon.preset')
    expect(issuesOf(variant((m) => (m.profiles.appstore.devices = ['iphone-6.9', 'tv'])))[0]!.path).toBe('profiles.appstore.devices.1')
  })

  it('rejects Object.prototype names as device', () => {
    expect(issuesOf(variant((m) => (m.profiles.appstore.devices = ['iphone-6.9', 'toString'])))[0]!.path).toBe(
      'profiles.appstore.devices.1',
    )
  })

  it('rejects bad defaultLocale and shot ids', () => {
    expect(issuesOf(variant((m) => (m.defaultLocale = 'ja')))[0]!.path).toBe('defaultLocale')
    expect(issuesOf(variant((m) => (m.profiles.appstore.shots[1].id = 'home')))[0]!.path).toBe('profiles.appstore.shots.1.id')
    expect(issuesOf(variant((m) => (m.profiles.appstore.shots[0].id = 'Home')))[0]!.path).toBe('profiles.appstore.shots.0.id')
  })

  it('reports all problems at once', () => {
    const issues = issuesOf(
      variant((m) => {
        m.profiles.favicon.preset = 'zzz'
        m.profiles.appstore.shots[0].sources.screen = 'bad name'
      }),
    )
    expect(issues.length).toBeGreaterThanOrEqual(2)
  })

  it('rejects more shots than the preset allows', () => {
    const issues = issuesOf(
      variant((m) => {
        m.profiles.appstore.shots = Array.from({ length: 11 }, (_, i) => ({ id: `s${i}`, sources: { screen: 'screen-home' } }))
      }),
    )
    expect(issues.map((i) => i.path)).toEqual(['profiles.appstore.shots'])
    expect(issues[0]!.message).toContain('10')
  })

  it('custom without size is rejected', () => {
    const issues = issuesOf(variant((m) => (m.profiles.hero = { preset: 'custom' })))
    expect(issues.map((i) => i.path)).toEqual(['profiles.hero.size'])
  })

  it('custom with size is accepted', () => {
    const json = variant((m) => (m.profiles.hero = { preset: 'custom', size: [800, 400], format: 'jpeg' }))
    expect(parseProjectConfig(json, registry, opts).profiles.hero!.size).toEqual([800, 400])
  })

  it('custom size must be 1–8192 on each side', () => {
    for (const size of [
      [0, 400],
      [800, 0],
      [8193, 400],
      [800, 8193],
    ]) {
      const issues = issuesOf(variant((m) => (m.profiles.hero = { preset: 'custom', size })))
      expect(issues.map((i) => i.path)).toEqual(['profiles.hero.size'])
    }
    const edge = variant((m) => (m.profiles.hero = { preset: 'custom', size: [1, 8192] }))
    expect(parseProjectConfig(edge, registry, opts).profiles.hero!.size).toEqual([1, 8192])
  })

  it('rejects other presets without outputs', () => {
    const empty = { ...builtinPresets.get('web/og')!, id: 'empty', outputs: [] }
    const withEmpty = { get: (id: string) => (id === 'empty' ? empty : registry.get(id)), list: () => [...registry.list(), empty] }
    const json = variant((m) => (m.profiles.e = { preset: 'empty', size: [10, 10] }))
    try {
      parseProjectConfig(json, withEmpty, opts)
      throw new Error('expected ConfigError')
    } catch (e) {
      expect((e as ConfigError).issues).toEqual([{ path: 'profiles.e.preset', message: '아직 지원하지 않는 프리셋입니다: empty' }])
    }
  })

  it('empty locales/devices/shots rejected', () => {
    expect(issuesOf(variant((m) => (m.locales = [])))[0]!.path).toBe('locales')
    expect(issuesOf(variant((m) => (m.profiles.appstore.locales = [])))[0]!.path).toBe('profiles.appstore.locales')
    expect(issuesOf(variant((m) => (m.profiles.appstore.devices = [])))[0]!.path).toBe('profiles.appstore.devices')
    expect(issuesOf(variant((m) => (m.profiles.appstore.shots = [])))[0]!.path).toBe('profiles.appstore.shots')
  })

  it('rejects duplicate devices', () => {
    const dup = issuesOf(variant((m) => (m.profiles.appstore.devices = ['ipad-13', 'iphone-6.9', 'ipad-13'])))
    expect(dup.map((i) => i.path)).toEqual(['profiles.appstore.devices.2'])
    expect(dup[0]!.message).toContain('ipad-13')
  })

  it('accepts several values on an axis without any path rule', () => {
    // 축마다 경로 자리표시자가 있어야 한다는 규칙은 레포 쪽 resolveOutputPath 가 본다.
    const json = variant((m) => (m.profiles.hero = { preset: 'custom', size: [10, 10], locales: ['ko', 'en'] }))
    expect(() => parseProjectConfig(json, registry, opts)).not.toThrow()
  })

  it('rejects unknown keys at every level', () => {
    expect(issuesOf(variant((m) => (m.extra = 1)))[0]!.path).toBe('')
    expect(issuesOf(variant((m) => (m.profiles.appstore.device = ['ipad-13'])))[0]!.path).toBe('profiles.appstore')
    expect(issuesOf(variant((m) => (m.profiles.appstore.shots[0].var = {})))[0]!.path).toBe('profiles.appstore.shots.0')
  })

  it("locales default to ['en'] and profiles may be empty", () => {
    const c = parseProjectConfig({ profiles: {} }, registry, opts)
    expect(c).toEqual({ locales: ['en'], defaultLocale: 'en', profiles: {} })
  })

  it('accepts the new-project document', () => {
    const doc = { locales: ['en'], defaultLocale: 'en', profiles: {} }
    expect(parseProjectConfig(doc, registry, opts)).toEqual(doc)
  })
})

describe('profile background', () => {
  it.each(BAD_COLORS)('rejects %j', (c) => {
    const issues = issuesOf(variant((m) => (m.profiles.favicon.background = c)))
    expect(issues.map((i) => i.path)).toEqual(['profiles.favicon.background'])
  })

  it('accepts a hex color', () => {
    expect(() =>
      parseProjectConfig(
        variant((m) => (m.profiles.favicon.background = '#0f172a')),
        registry,
        opts,
      ),
    ).not.toThrow()
  })
})
