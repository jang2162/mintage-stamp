import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as light from '../src/light.ts'

const HEAVY = ['sharp', 'satori', '@resvg/resvg-js', 'fontkit', '@realfavicongenerator/']

/** light.ts 에서 시작해 상대 import/export 를 따라가며 외부 모듈 지정자를 모은다. */
function externalSpecifiers(entry: string): Set<string> {
  const external = new Set<string>()
  const seen = new Set<string>()
  const visit = (file: string) => {
    if (seen.has(file)) return
    seen.add(file)
    const src = readFileSync(file, 'utf8')
    for (const m of src.matchAll(/(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\s*['"]([^'"]+)['"]/g)) {
      const spec = m[1] ?? m[2]!
      if (spec.startsWith('.')) visit(resolve(dirname(file), spec))
      else external.add(spec)
    }
  }
  visit(entry)
  return external
}

describe('@mintage/core/light', () => {
  it('light entry stays light', () => {
    const entry = resolve(dirname(fileURLToPath(import.meta.url)), '../src/light.ts')
    const specs = [...externalSpecifiers(entry)]
    expect(specs.filter((s) => HEAVY.some((h) => s === h || s.startsWith(h)))).toEqual([])
  })

  it('light does not import fontkit', () => {
    const entry = resolve(dirname(fileURLToPath(import.meta.url)), '../src/light.ts')
    expect([...externalSpecifiers(entry)].filter((s) => s.startsWith('fontkit'))).toEqual([])
    expect(typeof light.layerStyle).toBe('function')
    expect(light.resolveFontNames({ ko: 'A', '*': 'B' }, 'en')).toEqual(['B'])
  })

  it('exposes the lightweight surface', () => {
    expect(Object.keys(light).sort()).toEqual(
      [
        'API_LEVEL',
        'CUSTOM_PRESET_PREFIX',
        'ConfigError',
        'LOCALE_PATTERN',
        'PROJECT_PATTERN',
        'SLOT_PATTERN',
        'builtinPresets',
        'formatPresetTable',
        'groupOutputsByProfile',
        'deviceScreenStyle',
        'layerStyle',
        'missingInputs',
        'outputKeyId',
        'parsePresetDef',
        'parseProjectConfig',
        'parseRepoConfig',
        'pickSourceLocale',
        'presetSlots',
        'profileAxes',
        'profileTemplateId',
        'requiredSourceSlots',
        'resolveFontNames',
        'resolveOutputPath',
        'setShotSource',
        'setTextValue',
        'sha256Hex',
        'sourceRef',
        'suggestOutputPath',
        'suggestOutputs',
        'templateAssets',
        'templateFor',
        'templateSlots',
        'templateUsers',
        'templateVars',
      ].sort(),
    )
  })
})
