import { readFileSync } from 'node:fs'

import { FontError, FontSet, MissingGlyphError, loadBundledFonts, parseFontFile } from '../src/fonts.ts'

const latinOnly = parseFontFile(
  'LatinOnly',
  new Uint8Array(readFileSync(new URL('./fixtures/fonts/inter-latin-400-normal.woff', import.meta.url))),
)

describe('fonts', () => {
  it('pretendard covers korean and latin', async () => {
    const set = new FontSet(await loadBundledFonts())
    expect(() => set.assertCovers('한눈에 정리 Hello', ['Pretendard'])).not.toThrow()
  })

  it('loads five pretendard weights', async () => {
    const faces = await loadBundledFonts()
    expect(faces.map((f) => [f.name, f.weight, f.style])).toEqual([
      ['Pretendard', 400, 'normal'],
      ['Pretendard', 500, 'normal'],
      ['Pretendard', 600, 'normal'],
      ['Pretendard', 700, 'normal'],
      ['Pretendard', 800, 'normal'],
    ])
    expect(faces[0]!.hash).toMatch(/^[0-9a-f]{64}$/)
  })

  it('missing glyph throws', () => {
    const set = new FontSet([latinOnly])
    let error: unknown
    try {
      set.assertCovers('日本語', ['LatinOnly'])
    } catch (e) {
      error = e
    }
    expect(error).toBeInstanceOf(MissingGlyphError)
    expect((error as MissingGlyphError).chars).toContain('日')
    expect((error as MissingGlyphError).fonts).toEqual(['LatinOnly'])
  })

  it('fallback list covers', async () => {
    const set = new FontSet([latinOnly, ...(await loadBundledFonts())])
    expect(() => set.assertCovers('Hi 안녕', ['LatinOnly', 'Pretendard'])).not.toThrow()
  })

  it('unknown font name throws', () => {
    const set = new FontSet([latinOnly])
    expect(() => set.assertCovers('Hi', ['Nope'])).toThrow(FontError)
  })

  it('resolve by locale', () => {
    const set = new FontSet([])
    expect(set.resolve({ ja: 'A', '*': 'B' }, 'ja')).toEqual(['A'])
    expect(set.resolve({ ja: 'A', '*': 'B' }, 'ko')).toEqual(['B'])
    expect(set.resolve('A', 'ko')).toEqual(['A'])
    expect(set.resolve(['A', 'B'], 'ko')).toEqual(['A', 'B'])
    expect(set.resolve({ ja: ['A', 'C'] }, 'ja')).toEqual(['A', 'C'])
    expect(() => set.resolve({ ja: 'A' }, 'ko')).toThrow(FontError)
  })

  it('rejects woff2', () => {
    const data = new Uint8Array([0x77, 0x4f, 0x46, 0x32, 0, 0, 0, 0])
    expect(() => parseFontFile('X', data)).toThrow(new FontError('woff2 is not supported'))
  })
})
