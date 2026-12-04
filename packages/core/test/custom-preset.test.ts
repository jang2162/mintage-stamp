import { describe, expect, it } from 'vitest'
import { expandProject } from '../src/expand.ts'
import { ConfigError, parseProjectConfig } from '../src/project-config.ts'
import { mergeRegistry, parsePresetDef, toPreset } from '../src/presets/custom.ts'
import { builtinPresets } from '../src/presets/data.ts'
import { builtinTemplates } from '../src/template/builtin.ts'
import { BAD_COLORS } from './colors.ts'

const DEF = {
  title: 'Store banner',
  localized: false,
  outputs: [{ name: 'banner', width: 1200, height: 600, format: 'png', alpha: true }],
}

function issuesOf(json: unknown) {
  try {
    parsePresetDef(json)
  } catch (e) {
    if (e instanceof ConfigError) return e.issues
    throw e
  }
  throw new Error('통과하면 안 된다')
}

describe('parsePresetDef', () => {
  it('accepts a minimal template preset', () => {
    expect(parsePresetDef(DEF)).toEqual({ ...DEF, sources: [] })
  })

  it('preset def rejects unknown key', () => {
    expect(issuesOf({ ...DEF, kind: 'favicon' })).toEqual([{ path: '', message: '알 수 없는 키입니다: kind' }])
    expect(issuesOf({ ...DEF, id: 'custom/x' })[0]?.message).toContain('id')
    expect(issuesOf({ ...DEF, outputs: [{ ...DEF.outputs[0], extra: 1 }] })[0]?.path).toBe('outputs.0')
  })

  it('preset def rejects size over 8192', () => {
    expect(issuesOf({ ...DEF, outputs: [{ ...DEF.outputs[0], width: 8193 }] }).map((i) => i.path)).toEqual(['outputs.0.width'])
    expect(issuesOf({ ...DEF, outputs: [{ ...DEF.outputs[0], height: 0 }] }).map((i) => i.path)).toEqual(['outputs.0.height'])
    const device = { title: 'Phone', width: 9000, height: 100 }
    expect(issuesOf({ ...DEF, devices: { phone: device } }).map((i) => i.path)).toEqual(['devices.phone.width'])
    // 경계값은 통과한다.
    expect(() => parsePresetDef({ ...DEF, outputs: [{ ...DEF.outputs[0], width: 8192, height: 1 }] })).not.toThrow()
  })

  it('needs at least one output with a known format', () => {
    expect(issuesOf({ ...DEF, outputs: [] }).map((i) => i.path)).toEqual(['outputs'])
    expect(issuesOf({ ...DEF, outputs: [{ ...DEF.outputs[0], format: 'webp' }] }).map((i) => i.path)).toEqual(['outputs.0.format'])
  })

  it('output names are file-name safe and unique', () => {
    expect(issuesOf({ ...DEF, outputs: [{ ...DEF.outputs[0], name: '../x' }] }).map((i) => i.path)).toEqual(['outputs.0.name'])
    expect(issuesOf({ ...DEF, outputs: [DEF.outputs[0], DEF.outputs[0]] }).map((i) => i.path)).toEqual(['outputs.1.name'])
  })

  it('device keys follow SLOT_PATTERN and frame defaults', () => {
    expect(issuesOf({ ...DEF, devices: { 'bad/key': { title: 'x', width: 10, height: 10 } } })[0]?.path).toBe('devices.bad/key')
    const def = parsePresetDef({ ...DEF, devices: { phone: { title: 'Phone', width: 100, height: 200 } } })
    expect(def.devices?.phone?.frame).toEqual({ radius: 0, bezel: 0, color: '#000000' })
  })

  it.each(BAD_COLORS)('device frame color %j is rejected', (color) => {
    const devices = { phone: { title: 'Phone', width: 100, height: 200, frame: { radius: 0, bezel: 0, color } } }
    expect(issuesOf({ ...DEF, devices }).map((i) => i.path)).toEqual(['devices.phone.frame.color'])
  })

  it('constraints, localeMap and sources are checked', () => {
    expect(issuesOf({ ...DEF, constraints: { minCount: 3, maxCount: 2 } }).map((i) => i.path)).toEqual(['constraints'])
    expect(issuesOf({ ...DEF, localeMap: { en: '' } }).map((i) => i.path)).toEqual(['localeMap.en'])
    expect(issuesOf({ ...DEF, sources: [{ url: 'ftp://x', checkedAt: '2026-12-03' }] }).map((i) => i.path)).toEqual(['sources.0.url'])
  })
})

describe('custom registry', () => {
  it('toPreset fixes id, kind and target', () => {
    const p = toPreset('banner', parsePresetDef(DEF), 3)
    expect(p).toMatchObject({ id: 'custom/banner', kind: 'template', target: 'custom', version: 3, title: 'Store banner' })
  })

  it('mergeRegistry rejects non-custom id', () => {
    const fake = { ...toPreset('x', parsePresetDef(DEF), 1), id: 'appstore' }
    expect(() => mergeRegistry(builtinPresets, [fake])).toThrow(/custom\//)
  })

  it('mergeRegistry lists builtin then custom', () => {
    const reg = mergeRegistry(builtinPresets, [toPreset('banner', parsePresetDef(DEF), 1)])
    expect(reg.get('custom/banner')?.title).toBe('Store banner')
    expect(reg.get('appstore')).toBe(builtinPresets.get('appstore'))
    expect(reg.list().map((p) => p.id)).toEqual([...builtinPresets.list().map((p) => p.id), 'custom/banner'])
  })

  it('a custom preset version bump alone does not change fingerprints', () => {
    const config = {
      locales: ['en'],
      profiles: { banner: { preset: 'custom/banner', template: 'builtin/og-basic', sources: { logo: 'logo' }, vars: { title: 'Hi' } } },
    }
    const fp = (version: number, title: string) => {
      const presets = mergeRegistry(builtinPresets, [toPreset('banner', parsePresetDef({ ...DEF, title }), version)])
      const project = parseProjectConfig(config, presets, { templateNames: [] })
      const out = expandProject(project, { logo: { '*': 'h-logo' } }, { presets, templates: builtinTemplates, fontHashes: [] })
      expect(out.map((e) => e.error)).toEqual([undefined])
      return out.map((e) => e.fingerprint)
    }
    expect(fp(1, 'Store banner')[0]).not.toBe('')
    expect(fp(2, 'Renamed')).toEqual(fp(1, 'Store banner'))
  })
})
