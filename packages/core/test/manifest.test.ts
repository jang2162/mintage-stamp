import example from './fixtures/manifest.example.json' with { type: 'json' }
import { ManifestError, parseManifest, SLOT_PATTERN } from '../src/manifest.ts'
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

  it('rejects more shots than the preset allows', () => {
    const issues = issuesOf(
      variant((m) => {
        m.profiles.appstore.shots = Array.from({ length: 11 }, (_, i) => ({ id: `s${i}`, sources: { screen: 'screen-home' } }))
      }),
    )
    expect(issues.map((i) => i.path)).toEqual(['profiles.appstore.shots'])
    expect(issues[0].message).toContain('10')
  })

  it('custom without size is rejected', () => {
    const issues = issuesOf(variant((m) => (m.profiles.hero = { preset: 'custom', out: 'c/{locale}.png' })))
    expect(issues.map((i) => i.path)).toEqual(['profiles.hero.size'])
  })

  it('custom with size is accepted', () => {
    const json = variant((m) => (m.profiles.hero = { preset: 'custom', size: [800, 400], format: 'jpeg', out: 'c/{locale}.jpg' }))
    expect(parseManifest(json, registry).profiles.hero.size).toEqual([800, 400])
  })

  it('source keys and project template names follow SLOT_PATTERN (R21)', () => {
    const spaced = issuesOf(variant((m) => (m.sources['my logo'] = 'brand/logo.svg')))
    expect(spaced.map((i) => i.path)).toEqual(['sources.my logo'])
    const tmpl = issuesOf(variant((m) => (m.profiles['readme-banner'].template = 'project/bad name')))
    expect(tmpl.map((i) => i.path)).toEqual(['profiles.readme-banner.template'])
    const ok = variant((m) => {
      m.profiles['readme-banner'].template = 'project/hero.v2'
      m.templates = { 'hero.v2': 'brand/hero.json' }
    })
    expect(parseManifest(ok, registry).profiles['readme-banner'].template).toBe('project/hero.v2')
    expect(SLOT_PATTERN.test('screen-home')).toBe(true)
  })

  it('custom size must be 1–8192 on each side', () => {
    for (const size of [
      [0, 400],
      [800, 0],
      [8193, 400],
      [800, 8193],
    ]) {
      const issues = issuesOf(variant((m) => (m.profiles.hero = { preset: 'custom', size, out: 'c/{locale}.png' })))
      expect(issues.map((i) => i.path)).toEqual(['profiles.hero.size'])
    }
    const edge = variant((m) => (m.profiles.hero = { preset: 'custom', size: [1, 8192], out: 'c/{locale}.png' }))
    expect(parseManifest(edge, registry).profiles.hero.size).toEqual([1, 8192])
  })

  it('rejects other presets without outputs', () => {
    const empty = { ...builtinPresets.get('web/og')!, id: 'empty', outputs: [] }
    const withEmpty = { get: (id: string) => (id === 'empty' ? empty : registry.get(id)), list: () => [...registry.list(), empty] }
    const json = variant((m) => (m.profiles.e = { preset: 'empty', size: [10, 10], out: 'e/{locale}.png' }))
    try {
      parseManifest(json, withEmpty)
      throw new Error('expected ManifestError')
    } catch (e) {
      expect((e as ManifestError).issues).toEqual([{ path: 'profiles.e.preset', message: '아직 지원하지 않는 프리셋입니다: empty' }])
    }
  })

  it('empty locales/devices/shots rejected', () => {
    expect(issuesOf(variant((m) => (m.locales = [])))[0].path).toBe('locales')
    expect(issuesOf(variant((m) => (m.profiles.appstore.locales = [])))[0].path).toBe('profiles.appstore.locales')
    expect(issuesOf(variant((m) => (m.profiles.appstore.devices = [])))[0].path).toBe('profiles.appstore.devices')
    expect(issuesOf(variant((m) => (m.profiles.appstore.shots = [])))[0].path).toBe('profiles.appstore.shots')
  })

  it('bundle presets need a directory out', () => {
    const issues = issuesOf(variant((m) => (m.profiles.logo = { preset: 'logo', out: 'brand/logo.png' })))
    expect(issues.map((i) => i.path)).toEqual(['profiles.logo.out'])
    expect(issues[0].message).toContain('/')
    expect(issuesOf(variant((m) => (m.profiles.favicon.out = 'public')))[0].path).toBe('profiles.favicon.out')
    expect(() =>
      parseManifest(
        variant((m) => (m.profiles.logo = { preset: 'logo', out: 'brand/' })),
        registry,
      ),
    ).not.toThrow()
  })

  it('rejects out paths that leave the repo', () => {
    for (const out of ['/etc/x.png', '../x.png', 'a/../../b.png', 'a/..', 'a\\b.png', 'C:x.png', 'c:/x.png']) {
      const issues = issuesOf(variant((m) => (m.profiles['readme-banner'].out = out)))
      expect(issues.map((i) => i.path)).toContain('profiles.readme-banner.out')
    }
    for (const out of ['og.png', 'public/og.png', 'a..b/og.png', './og.png']) {
      expect(() =>
        parseManifest(
          variant((m) => (m.profiles['readme-banner'].out = out)),
          registry,
        ),
      ).not.toThrow()
    }
  })

  it('rejects unknown keys at every level', () => {
    expect(issuesOf(variant((m) => (m.extra = 1)))[0].path).toBe('')
    expect(issuesOf(variant((m) => (m.profiles.appstore.device = ['ipad-13'])))[0].path).toBe('profiles.appstore')
    expect(issuesOf(variant((m) => (m.profiles.appstore.shots[0].var = {})))[0].path).toBe('profiles.appstore.shots.0')
  })

  it('rejects empty locales and duplicate devices', () => {
    expect(issuesOf(variant((m) => (m.profiles.appstore.locales = [])))[0].path).toBe('profiles.appstore.locales')
    expect(issuesOf(variant((m) => (m.locales = [])))[0].path).toBe('locales')
    const dup = issuesOf(variant((m) => (m.profiles.appstore.devices = ['ipad-13', 'iphone-6.9', 'ipad-13'])))
    expect(dup.map((i) => i.path)).toEqual(['profiles.appstore.devices.2'])
    expect(dup[0].message).toContain('ipad-13')
  })

  it("locales default to ['en']", () => {
    const m = parseManifest({ server: 's', project: 'p', sources: {}, profiles: {} }, registry)
    expect(m.locales).toEqual(['en'])
    expect(m.defaultLocale).toBe('en')
  })

  it('allows $schema', () => {
    const m = parseManifest(
      variant((x) => (x.$schema = 'https://example.com/mintage.schema.json')),
      registry,
    )
    expect(m.project).toBe(example.project)
  })

  it('templates paths validated', () => {
    for (const bad of ['/abs/a.json', '../a.json', 'a/../../b.json', 'a\\b.json', 'C:/a.json']) {
      const issues = issuesOf(variant((x) => (x.templates = { card: bad })))
      expect(issues.map((i) => i.path)).toContain('templates.card')
    }
    const m = parseManifest(
      variant((x) => (x.templates = { card: 'brand/card.json' })),
      registry,
    )
    expect(m.templates).toEqual({ card: 'brand/card.json' })
  })

  it('templates names validated', () => {
    const issues = issuesOf(variant((x) => (x.templates = { '-bad': 'a.json' })))
    expect(issues.map((i) => i.path)).toContain('templates.-bad')
  })

  it('project template must be declared', () => {
    const name = Object.keys(example.profiles)[0]!
    const edit = (templates?: Record<string, string>) =>
      variant((x) => {
        x.profiles[name].template = 'project/card'
        if (templates) x.templates = templates
      })
    expect(issuesOf(edit()).map((i) => i.path)).toContain(`profiles.${name}.template`)
    expect(issuesOf(edit({ other: 'o.json' })).map((i) => i.path)).toContain(`profiles.${name}.template`)
    const paths = (() => {
      try {
        parseManifest(edit({ card: 'card.json' }), registry)
        return []
      } catch (e) {
        return (e as ManifestError).issues.map((i) => i.path)
      }
    })()
    expect(paths).not.toContain(`profiles.${name}.template`)
  })
})
