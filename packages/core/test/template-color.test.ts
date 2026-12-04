import { isCssColor } from '../src/template/color.ts'
import { BAD_COLORS, GOOD_COLORS } from './colors.ts'

describe('isCssColor', () => {
  it.each(GOOD_COLORS)('accepts %j', (c) => expect(isCssColor(c)).toBe(true))
  it.each(BAD_COLORS)('rejects %j', (c) => expect(isCssColor(c)).toBe(false))
})
