import { builtinPresets } from '../src/presets/data.ts'
import { formatPresetTable } from '../src/presets/table.ts'

describe('builtin presets', () => {
  it('every preset has a source url and checkedAt', () => {
    for (const p of builtinPresets.list()) {
      expect(p.sources.length, p.id).toBeGreaterThan(0)
      for (const s of p.sources) {
        expect(s.url, p.id).toMatch(/^https:\/\//)
        expect(s.checkedAt, p.id).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      }
    }
  })

  it('appstore forbids alpha and caps 10', () => {
    const p = builtinPresets.get('appstore')!
    expect(p.outputs.length).toBeGreaterThan(0)
    expect(p.outputs.every((o) => o.alpha === false)).toBe(true)
    expect(p.constraints?.maxCount).toBe(10)
    expect(Object.keys(p.devices ?? {})).toEqual(expect.arrayContaining(['iphone-6.9', 'ipad-13']))
  })

  it('github social preview is 1280x640', () => {
    const o = builtinPresets.get('github/social-preview')!.outputs[0]
    expect([o.width, o.height]).toEqual([1280, 640])
  })

  it('table groups by target', () => {
    const t = formatPresetTable(builtinPresets.list())
    expect(t).toContain('favicon')
    expect(t).toContain('appstore')
    expect(t).toContain('1280×640')
  })

  it('table is in English', () => {
    const t = formatPresetTable(builtinPresets.list())
    // CLI 의 사람이 읽는 출력은 영어다. presets 표는 그대로 CLI 에 찍힌다.
    expect(t).not.toMatch(/[가-힣]/)
    expect(t).toMatch(/^id\s+title\s+sizes\s+formats\s+constraints$/m)
    expect(t).toContain('png (no alpha)')
    expect(t).toContain('min 1, max 10')
  })

  it('table filters by target', () => {
    const t = formatPresetTable(builtinPresets.list(), { target: 'github' })
    expect(t).toContain('github/readme-banner')
    expect(t).not.toContain('appstore')
  })
})
