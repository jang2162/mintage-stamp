import example from './fixtures/project-config.example.json' with { type: 'json' }
import { expandProfile, expandProject, outputKeyId } from '../src/expand.ts'
import type { SourceIndex } from '../src/expand.ts'
import { canonicalJson, fingerprint, RENDERER_VERSION, sha256Hex } from '../src/hash.ts'
import { parseProjectConfig } from '../src/project-config.ts'
import type { ProjectConfig } from '../src/project-config.ts'
import { builtinPresets } from '../src/presets/data.ts'
import { builtinTemplates } from '../src/template/builtin.ts'

const ctx = { presets: builtinPresets, templates: builtinTemplates, fontHashes: ['font-a', 'font-b'] }

const baseSources: SourceIndex = {
  logo: { '*': 'h-logo' },
  'screen-home': { ko: 'h-home-ko', en: 'h-home-en' },
  'screen-list': { ko: 'h-list-ko', en: 'h-list-en' },
}

function manifest(edit?: (m: any) => void): ProjectConfig {
  const m = structuredClone(example) as any
  edit?.(m)
  return parseProjectConfig(m, builtinPresets, { templateNames: [] })
}

function sources(edit?: (s: SourceIndex) => void): SourceIndex {
  const s = structuredClone(baseSources)
  edit?.(s)
  return s
}

describe('expandProfile', () => {
  it('appstore expands locale x device x shot', () => {
    const out = expandProfile('appstore', manifest(), sources(), ctx)
    expect(out).toHaveLength(8)
    expect(out.every((o) => !o.error)).toBe(true)
    expect(new Set(out.map((o) => outputKeyId(o.key))).size).toBe(8)
    // {locale} 에 넣을 값은 프리셋 localeMap 을 거친다(en → en-US).
    expect(new Set(out.map((o) => o.localeDir))).toEqual(new Set(['ko', 'en-US']))
    expect(out.every((o) => o.bundle === false && o.format === 'png')).toBe(true)

    const ipad = out.find((o) => outputKeyId(o.key) === 'appstore/home/ipad-13/en')!
    expect([ipad.output.width, ipad.output.height]).toEqual([2064, 2752])
    expect(ipad.device?.title).toBe('iPad 13"')
    expect(ipad.templateId).toBe('builtin/appstore-frame')
    expect(ipad.images).toEqual({ screen: 'h-home-en' })
    expect(ipad.vars.title).toBe('Everything at a glance')
    expect(ipad.fingerprint).toMatch(/^[0-9a-f]{64}$/)
    // builtin preset objects are shared; expansion must not mutate them
    expect(builtinPresets.get('appstore')!.outputs[0].width).toBe(1320)
  })

  it('missing localized var fails only that locale', () => {
    const m = manifest((m) => delete m.profiles.appstore.shots[0].vars.title.en)
    const out = expandProfile('appstore', m, sources(), ctx)
    const failed = out.filter((o) => o.error)
    expect(failed.map((o) => outputKeyId(o.key)).sort()).toEqual(['appstore/home/iphone-6.9/en', 'appstore/home/ipad-13/en'].sort())
    expect(failed.every((o) => o.fingerprint === '')).toBe(true)
    expect(failed[0].error).toContain('title')
    expect(out.filter((o) => !o.error)).toHaveLength(6)
  })

  it('localized source falls back to shared then default', () => {
    const onlyKo = sources((s) => (s['screen-home'] = { ko: 'h-home-ko' }))
    const en = expandProfile('appstore', manifest(), onlyKo, ctx).find((o) => outputKeyId(o.key) === 'appstore/home/iphone-6.9/en')!
    expect(en.error).toBeUndefined()
    expect(en.images.screen).toBe('h-home-ko')
    expect(en.notes.join('\n')).toContain('screen-home: en 없음 → ko 원본 사용')

    const withShared = sources((s) => (s['screen-home'] = { ko: 'h-home-ko', '*': 'h-home-shared' }))
    const en2 = expandProfile('appstore', manifest(), withShared, ctx).find((o) => outputKeyId(o.key) === 'appstore/home/iphone-6.9/en')!
    expect(en2.images.screen).toBe('h-home-shared')
    expect(en2.notes.join('\n')).toContain('screen-home: en 없음 → 공통 원본 사용')
  })

  it('shared-only source slot leaves no fallback note', () => {
    const outs = expandProject(manifest(), sources(), ctx)
    const usingLogo = outs.filter((o) => Object.values(o.images).includes('h-logo'))
    expect(usingLogo.map((o) => outputKeyId(o.key)).sort()).toEqual(['favicon/-/-/-', 'readme-banner/-/-/en'])
    for (const o of usingLogo) expect(o.notes).toEqual([])
  })

  it('localized slot falling to the shared copy still notes it', () => {
    const shared = sources((s) => (s['screen-home'] = { ja: 'h-home-ja', '*': 'h-home-shared' }))
    const out = expandProfile('appstore', manifest(), shared, ctx).find((o) => outputKeyId(o.key) === 'appstore/home/iphone-6.9/en')!
    expect(out.images.screen).toBe('h-home-shared')
    expect(out.notes).toEqual(['screen-home: en 없음 → 공통 원본 사용'])
  })

  it('missing source fails the output', () => {
    const none = sources((s) => delete s['screen-list'])
    const out = expandProfile('appstore', manifest(), none, ctx)
    expect(out.filter((o) => o.error)).toHaveLength(4)
    expect(out.find((o) => o.error)!.error).toContain('screen-list')
  })

  it('non-localized preset expands once', () => {
    const out = expandProfile('favicon', manifest(), sources(), ctx)
    expect(out).toHaveLength(1)
    expect(out[0].key).toEqual({ profile: 'favicon', shot: null, device: null, locale: null })
    expect(out[0].templateId).toBeNull()
    expect(out[0].images).toEqual({ icon: 'h-logo' })
    expect(out[0].bundle).toBe(true)
    expect(out[0].localeDir).toBeNull()
    expect(out[0].format).toBeNull()
    expect(out[0].output.name).toBe('favicon')
    // 언어 축이 없으면 기본 언어로 그린다
    expect(out[0].locale).toBe('ko')
  })

  it('logo resize notes missing logo-dark and expands once', () => {
    const m = manifest((m) => (m.profiles.logo = { preset: 'logo' }))
    const out = expandProfile('logo', m, sources(), ctx)
    expect(out).toHaveLength(1)
    expect(out[0].images).toEqual({ logo: 'h-logo' })
    expect(out[0].notes).toContain('logo-dark 없음')

    const withDark = expandProfile(
      'logo',
      m,
      sources((s) => (s['logo-dark'] = { '*': 'h-dark' })),
      ctx,
    )
    expect(withDark[0].images).toEqual({ logo: 'h-logo', 'logo-dark': 'h-dark' })
    expect(withDark[0].fingerprint).not.toBe(out[0].fingerprint)
  })

  it('fingerprint stable and specific', () => {
    const a = expandProfile('appstore', manifest(), sources(), ctx)
    const b = expandProfile('appstore', manifest(), sources(), ctx)
    expect(a.map((o) => o.fingerprint)).toEqual(b.map((o) => o.fingerprint))
    expect(new Set(a.map((o) => o.fingerprint)).size).toBe(8)

    const changed = expandProfile(
      'appstore',
      manifest(),
      sources((s) => (s['screen-list'] = { ko: 'h-list-ko-2', en: 'h-list-en-2' })),
      ctx,
    )
    for (let i = 0; i < a.length; i++) {
      const same = a[i].fingerprint === changed[i].fingerprint
      expect(same, outputKeyId(a[i].key)).toBe(a[i].key.shot === 'home')
    }
  })

  it('fingerprint changes with fonts and template', () => {
    const a = expandProfile('readme-banner', manifest(), sources(), ctx)[0]
    const fonts = expandProfile('readme-banner', manifest(), sources(), { ...ctx, fontHashes: ['font-c'] })[0]
    expect(fonts.fingerprint).not.toBe(a.fingerprint)
    const reordered = expandProfile('readme-banner', manifest(), sources(), {
      ...ctx,
      fontHashes: ['font-b', 'font-a'],
    })[0]
    expect(reordered.fingerprint).toBe(a.fingerprint)
  })

  it('shot template overrides profile template', () => {
    const custom = { ...builtinTemplates['builtin/appstore-frame']!, size: [1290, 2796] as [number, number] }
    const m = manifest()
    m.profiles.appstore!.shots![1] = { ...m.profiles.appstore!.shots![1]!, template: 'project/alt' }
    const out = expandProfile('appstore', m, sources(), { ...ctx, templates: { ...builtinTemplates, 'project/alt': custom } })
    for (const o of out) {
      expect(o.error, outputKeyId(o.key)).toBeUndefined()
      expect(o.templateId).toBe(o.key.shot === 'list' ? 'project/alt' : 'builtin/appstore-frame')
    }
  })

  it('fingerprint changes only for the shot whose template changed', () => {
    const alt = { ...builtinTemplates['builtin/appstore-frame']! }
    const altCtx = (doc: typeof alt) => ({ ...ctx, templates: { ...builtinTemplates, 'project/alt': doc } })
    const m = manifest()
    m.profiles.appstore!.shots![1] = { ...m.profiles.appstore!.shots![1]!, template: 'project/alt' }
    const a = expandProfile('appstore', m, sources(), altCtx(alt))
    const b = expandProfile(
      'appstore',
      m,
      sources(),
      altCtx({ ...alt, layers: [...alt.layers, { type: 'rect', x: 0, y: 0, w: 1, h: 1, fill: '#000' }] }),
    )
    expect(a.map((o) => outputKeyId(o.key))).toEqual(b.map((o) => outputKeyId(o.key)))
    for (let i = 0; i < a.length; i++) {
      expect(a[i].fingerprint).toMatch(/^[0-9a-f]{64}$/)
      expect(a[i].fingerprint === b[i].fingerprint, outputKeyId(a[i].key)).toBe(a[i].key.shot === 'home')
    }
  })

  it('missing shot template fails only that shot', () => {
    const m = manifest()
    m.profiles.appstore!.shots![0] = { ...m.profiles.appstore!.shots![0]!, template: 'project/gone' }
    const out = expandProfile('appstore', m, sources(), ctx)
    for (const o of out) {
      if (o.key.shot === 'home') expect(o.error).toContain('project/gone')
      else expect(o.error).toBeUndefined()
    }
  })

  it('fingerprint ignores output paths', () => {
    // 경로는 레포마다 다르므로 지문의 입력이 아니다. 지문을 입력에서 직접 다시 계산해 경로가 끼지 않았음을 고정한다.
    const [a] = expandProfile('readme-banner', manifest(), sources(), ctx)
    expect(a).not.toHaveProperty('outPath')
    const expected = fingerprint({
      sources: { 'logo@*': 'h-logo' },
      template: sha256Hex(canonicalJson(builtinTemplates['builtin/banner-basic'])),
      preset: { id: 'github/readme-banner', version: 1 },
      settings: { output: a!.output, vars: a!.vars, key: a!.key, locale: 'en' },
      renderer: RENDERER_VERSION,
      fonts: ctx.fontHashes,
    })
    expect(a!.fingerprint).toBe(expected)
  })

  it('readme-banner limited to en', () => {
    const out = expandProfile('readme-banner', manifest(), sources(), ctx)
    expect(out).toHaveLength(1)
    expect(out[0].key.locale).toBe('en')
    expect(out[0].locale).toBe('en')
    expect(out[0].localeDir).toBe('en')
    expect(out[0].images).toEqual({ logo: 'h-logo' })
    expect(out[0].vars).toEqual({ title: 'Tote Notes', 'brand.background': '#0f172a', 'brand.foreground': '#ffffff' })
  })

  it('missing template fails the output', () => {
    const m = manifest((m) => (m.profiles['readme-banner'].template = 'nope'))
    const out = expandProfile('readme-banner', m, sources(), ctx)
    expect(out[0].error).toContain('nope')
    expect(out[0].fingerprint).toBe('')
  })
})

describe('custom and template vars', () => {
  it('custom with size expands to that size', () => {
    const m = manifest((m) => {
      m.profiles.hero = {
        preset: 'custom',
        template: 'builtin/banner-basic',
        locales: ['en'],
        size: [800, 400],
        vars: { title: 'Hero', 'brand.background': '#000000', 'brand.foreground': '#ffffff' },
      }
    })
    const out = expandProfile('hero', m, sources(), ctx)
    expect(out).toHaveLength(1)
    expect(out[0].error).toBeUndefined()
    expect(out[0].output).toEqual({ name: 'custom', width: 800, height: 400, format: 'png', alpha: true })
    expect(out[0].format).toBe('png')
    expect(out[0].fingerprint).toMatch(/^[0-9a-f]{64}$/)
    expect(builtinPresets.get('custom')!.outputs).toEqual([])
  })

  it('custom jpeg has no alpha', () => {
    const m = manifest((m) => {
      m.profiles.hero = {
        preset: 'custom',
        template: 'builtin/banner-basic',
        locales: ['en'],
        size: [10, 20],
        format: 'jpeg',
      }
      m.profiles.hero.vars = m.profiles['readme-banner'].vars
    })
    expect(expandProfile('hero', m, sources(), ctx)[0].format).toBe('jpeg')
    expect(expandProfile('hero', m, sources(), ctx)[0].output).toEqual({
      name: 'custom',
      width: 10,
      height: 20,
      format: 'jpeg',
      alpha: false,
    })
  })

  it('missing template var fails that output only', () => {
    const m = manifest((m) => {
      m.profiles.other = structuredClone(m.profiles['readme-banner'])
      delete m.profiles['readme-banner'].vars.title
    })
    const [broken] = expandProfile('readme-banner', m, sources(), ctx)
    expect(broken.error).toBe('변수가 없습니다: title')
    expect(broken.fingerprint).toBe('')
    const [ok] = expandProfile('other', m, sources(), ctx)
    expect(ok.error).toBeUndefined()
  })

  it('lists several missing template vars sorted', () => {
    const m = manifest((m) => (m.profiles['readme-banner'].vars = { 'brand.background': '#000000' }))
    expect(expandProfile('readme-banner', m, sources(), ctx)[0].error).toBe('변수가 없습니다: brand.foreground, title')
  })
})

describe('outputKeyId', () => {
  it('uses - for empty axes', () => {
    expect(outputKeyId({ profile: 'favicon', shot: null, device: null, locale: null })).toBe('favicon/-/-/-')
  })
})

describe('expandProject', () => {
  it('expands every profile', () => {
    expect(expandProject(manifest(), sources(), ctx)).toHaveLength(1 + 1 + 8)
  })
})
