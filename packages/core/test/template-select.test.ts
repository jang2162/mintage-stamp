import { templateFor } from '../src/template/select.ts'
import { builtinPresets } from '../src/presets/data.ts'

const appstore = builtinPresets.get('appstore')!

describe('templateFor', () => {
  it('shot template overrides profile template', () => {
    const profile = { preset: 'appstore', template: 'project/a', shots: [{ id: 'one', template: 'project/b' }, { id: 'two' }] }
    expect(templateFor(profile, profile.shots[0], appstore)).toBe('project/b')
    expect(templateFor(profile, profile.shots[1], appstore)).toBe('project/a')
    expect(templateFor(profile, undefined, appstore)).toBe('project/a')
  })

  it('falls back to the preset default and is undefined for non-template presets', () => {
    expect(templateFor({ preset: 'appstore' }, undefined, appstore)).toBe('builtin/appstore-frame')
    expect(templateFor({ preset: 'favicon', template: 'project/x' }, undefined, builtinPresets.get('favicon')!)).toBeUndefined()
  })
})
