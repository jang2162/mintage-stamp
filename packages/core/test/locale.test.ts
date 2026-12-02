import { isLocalizedMap } from '../src/locale.ts'

describe('isLocalizedMap', () => {
  it('accepts an object whose keys are BCP 47 codes', () => {
    expect(isLocalizedMap({ ko: 'a', en: 'b' })).toBe(true)
    expect(isLocalizedMap({ 'zh-Hans': 'a' })).toBe(true)
  })

  it('rejects primitives, arrays, null and non-locale keys', () => {
    expect(isLocalizedMap('a')).toBe(false)
    expect(isLocalizedMap(null)).toBe(false)
    expect(isLocalizedMap(['a'])).toBe(false)
    expect(isLocalizedMap({ title: 'a' })).toBe(false)
    expect(isLocalizedMap({ 'brand.background': 'a' })).toBe(false)
  })
})
