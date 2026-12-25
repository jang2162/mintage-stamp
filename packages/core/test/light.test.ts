import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as light from '../src/light.ts'

const HEAVY = ['sharp', 'satori', '@resvg/resvg-js', 'fontkit', '@realfavicongenerator/']

/** light.ts 에서 시작해 상대 import/export 를 따라가며 외부 모듈 지정자를 모은다. 타입만 가져오는 문은 실행 때 사라지므로 건너뛴다. */
function externalSpecifiers(entry: string): Set<string> {
  const external = new Set<string>()
  const seen = new Set<string>()
  const visit = (file: string) => {
    if (seen.has(file)) return
    seen.add(file)
    const src = readFileSync(file, 'utf8')
    for (const m of src.matchAll(/(?:import|export)\s+(?!type\b)[^'"]*?from\s*['"]([^'"]+)['"]|import\s*['"]([^'"]+)['"]/g)) {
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

  // 웹의 개발 서버는 node 내장을 빈 모듈로 바꾸고, 그것을 읽는 화면은 열자마자 오류가 난다. 빌드본은 안 쓰는 import 를 지워 멀쩡해 보인다.
  it('light does not import node builtins', () => {
    const entry = resolve(dirname(fileURLToPath(import.meta.url)), '../src/light.ts')
    expect([...externalSpecifiers(entry)].filter((s) => s.startsWith('node:'))).toEqual([])
  })

  it('light does not import fontkit', () => {
    const entry = resolve(dirname(fileURLToPath(import.meta.url)), '../src/light.ts')
    expect([...externalSpecifiers(entry)].filter((s) => s.startsWith('fontkit'))).toEqual([])
    expect(typeof light.layerStyle).toBe('function')
    expect(light.resolveFontNames({ ko: 'A', '*': 'B' }, 'en')).toEqual(['B'])
  })

  it('readApiError reads both error shapes and nothing else', () => {
    const old = { error: { code: 'version_conflict', message: 'm', issues: [{ path: 'p', message: 'q' }] }, version: 3 }
    const { error, ...extra } = old
    const problem = { ...extra, type: 'about:blank', title: 'T', status: 412, code: error.code, userMessage: 'm', issues: error.issues }
    expect(light.readApiError(old)).toEqual(old)
    expect(light.readApiError(problem)).toMatchObject(old)
    expect(light.readApiError({ title: 'Not found', code: 'not_found' })?.error).toEqual({ code: 'not_found', message: 'Not found' })
    for (const other of [null, 'x', [], {}, { message: 'proxy' }]) expect(light.readApiError(other)).toBeUndefined()
  })

  it('exposes the lightweight surface', () => {
    expect(Object.keys(light).sort()).toEqual(
      [
        'API_LEVEL',
        'CUSTOM_PRESET_PREFIX',
        'ConfigError',
        'LOCALE_PATTERN',
        'ORG_BASE',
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
        'readApiError',
        'requiredSourceSlots',
        'resolveFontNames',
        'resolveOutputPath',
        'setShotSource',
        'setTextValue',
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
