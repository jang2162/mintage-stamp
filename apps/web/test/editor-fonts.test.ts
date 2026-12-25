import type { FontInfo } from '@mintage/core/light'

import { ensureFonts } from '../src/editor/fonts.ts'

afterEach(() => vi.unstubAllGlobals())

function fakeFontFace() {
  const made: { family: string; source: string; descriptors: FontFaceDescriptors; load: ReturnType<typeof vi.fn> }[] = []
  class FakeFontFace {
    family: string
    load = vi.fn(async () => this)
    constructor(family: string, source: string, descriptors: FontFaceDescriptors) {
      this.family = family
      made.push({ family, source, descriptors, load: this.load })
    }
  }
  const add = vi.fn()
  vi.stubGlobal('FontFace', FakeFontFace)
  Object.defineProperty(document, 'fonts', { value: { add, delete: vi.fn() }, configurable: true })
  return { made, add }
}

const font = (over: Partial<FontInfo>): FontInfo => ({
  name: 'Pretendard',
  weight: 400,
  style: 'normal',
  hash: 'a'.repeat(64),
  builtin: true,
  ...over,
})

test('fonts registered from font file route', async () => {
  const { made, add } = fakeFontFace()
  await ensureFonts([font({ hash: '1'.repeat(64), weight: 700 }), font({ name: 'Noto', hash: '2'.repeat(64), style: 'italic' })])
  expect(made.map((m) => [m.family, m.source, m.descriptors])).toEqual([
    ['Pretendard', `url("/api/v1/orgs/default/fonts/${'1'.repeat(64)}/file")`, { weight: '700', style: 'normal' }],
    ['Noto', `url("/api/v1/orgs/default/fonts/${'2'.repeat(64)}/file")`, { weight: '400', style: 'italic' }],
  ])
  expect(add).toHaveBeenCalledTimes(2)
  expect(made.every((m) => m.load.mock.calls.length === 1)).toBe(true)

  // 같은 파일은 한 번만 등록하고, 해시가 없는 글꼴은 받을 주소가 없어 건너뛴다.
  await ensureFonts([font({ hash: '1'.repeat(64), weight: 700 }), font({ hash: null })])
  expect(made).toHaveLength(2)
})

test('a font that fails to load is tried again next time', async () => {
  vi.stubGlobal(
    'FontFace',
    class {
      load = vi.fn(async () => {
        throw new Error('offline')
      })
    },
  )
  Object.defineProperty(document, 'fonts', { value: { add: vi.fn(), delete: vi.fn() }, configurable: true })
  // 던지지 않고 받지 못한 글꼴 이름을 돌려준다 — 캔버스는 대체 글꼴로 그리며 경고하고 서버 미리보기가 정답이다.
  await expect(ensureFonts([font({ hash: '4'.repeat(64) })])).resolves.toEqual(['Pretendard'])
  const { made } = fakeFontFace()
  await ensureFonts([font({ hash: '4'.repeat(64) })])
  expect(made).toHaveLength(1)
})
