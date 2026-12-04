import { FontError } from '../src/font-names.ts'
import { resolveFontNames } from '../src/font-names.ts'
import type { Layer } from '../src/template/schema.ts'
import { layerStyle } from '../src/template/style.ts'
import type { StyleContext } from '../src/template/style.ts'
import { BAD_COLORS, GOOD_COLORS } from './colors.ts'

const ctx = (over: Partial<StyleContext> = {}): StyleContext => ({
  scale: { x: 2, y: 2 },
  out: { w: 800, h: 400 },
  vars: {},
  fontFamilies: () => ['Pretendard'],
  ...over,
})

describe('layerStyle', () => {
  it('rect keeps the position, size and color the renderer used', () => {
    expect(layerStyle({ type: 'rect', x: 10, y: 20, fill: '#123456', radius: 4 }, ctx())).toEqual({
      position: 'absolute',
      left: 20,
      top: 40,
      width: 780,
      height: 360,
      backgroundColor: '#123456',
      borderRadius: 8,
    })
  })

  it('layerStyle rotates around center', () => {
    const style = layerStyle({ type: 'rect', x: 0, y: 0, w: 10, h: 10, fill: '#000', rotate: 30 }, ctx())
    expect(style.transform).toBe('rotate(30deg)')
    expect(style.transformOrigin).toBe('center')
  })

  it('no rotate or opacity keys when absent', () => {
    const style = layerStyle({ type: 'rect', fill: '#000' }, ctx())
    expect(Object.keys(style)).not.toContain('transform')
    expect(Object.keys(style)).not.toContain('opacity')
  })

  it('opacity is passed through', () => {
    expect(layerStyle({ type: 'rect', fill: '#000', opacity: 0.25 }, ctx()).opacity).toBe(0.25)
  })

  it('layerStyle gradient css', () => {
    const layer: Layer = {
      type: 'rect',
      fill: {
        type: 'linear',
        angle: 90,
        stops: [
          { offset: 0, color: '#ff0000' },
          { offset: 0.5, color: '{{mid}}' },
          { offset: 1, color: '#0000ff' },
        ],
      },
    }
    const style = layerStyle(layer, ctx({ vars: { mid: '#00ff00' } }))
    expect(style.backgroundImage).toBe('linear-gradient(90deg, #ff0000 0%, #00ff00 50%, #0000ff 100%)')
    expect(Object.keys(style)).not.toContain('backgroundColor')
  })

  it('layerStyle substitutes vars in color', () => {
    const c = ctx({ vars: { bg: '#abcdef', fg: '#010203' } })
    expect(layerStyle({ type: 'rect', fill: '{{bg}}' }, c).backgroundColor).toBe('#abcdef')
    const text: Layer = { type: 'text', var: 't', x: 0, y: 0, font: 'Pretendard', size: 10, color: '{{ fg }}' }
    expect(layerStyle(text, c).color).toBe('#010203')
  })

  it('missing color var leaves the color unset', () => {
    expect(layerStyle({ type: 'rect', fill: '{{bg}}' }, ctx())).not.toHaveProperty('backgroundColor')
  })

  it('text uses resolved families and scales size by the smaller axis', () => {
    const text: Layer = { type: 'text', var: 't', x: 5, y: 5, font: 'X', size: 10, weight: 700, align: 'center', maxLines: 2 }
    expect(layerStyle(text, ctx({ scale: { x: 2, y: 3 }, fontFamilies: () => ['A', 'B'] }))).toEqual({
      position: 'absolute',
      display: 'block',
      left: 10,
      top: 15,
      width: 790,
      fontFamily: 'A, B',
      fontSize: 20,
      fontWeight: 700,
      color: '#000000',
      textAlign: 'center',
      lineHeight: 1.2,
      lineClamp: 2,
    })
  })

  it('image keeps fit and radius', () => {
    expect(layerStyle({ type: 'image', slot: 's', x: 1, y: 1, w: 10, h: 10, fit: 'cover' }, ctx())).toMatchObject({
      left: 2,
      top: 2,
      width: 20,
      height: 20,
      objectFit: 'cover',
      borderRadius: 0,
    })
  })

  it('device-frame box follows device aspect and frame', () => {
    const layer: Layer = { type: 'device-frame', slot: 's', x: 0, y: 0, h: 100 }
    const style = layerStyle(layer, ctx({ deviceAspect: 0.5, deviceFrame: { height: 1000, radius: 100, bezel: 20, color: '#111' } }))
    // 출력 높이 200 → 기기 높이 1000 의 0.2 배.
    expect(style).toMatchObject({ width: 100, height: 200, padding: 4, borderRadius: 20, backgroundColor: '#111' })
  })

  it('device-frame without device aspect throws', () => {
    expect(() => layerStyle({ type: 'device-frame', slot: 's', x: 0, y: 0, h: 100 }, ctx())).toThrow()
  })
})

describe('resolveFontNames', () => {
  it('resolves string, list and per-locale refs', () => {
    expect(resolveFontNames('A', 'ko')).toEqual(['A'])
    expect(resolveFontNames(['A', 'B'], 'ko')).toEqual(['A', 'B'])
    expect(resolveFontNames({ ko: 'K', '*': ['D'] }, 'ko')).toEqual(['K'])
    expect(resolveFontNames({ ko: 'K', '*': ['D'] }, 'en')).toEqual(['D'])
  })

  it('throws FontError when no font for locale', () => {
    expect(() => resolveFontNames({ ko: 'K' }, 'en')).toThrow(FontError)
  })
})

describe('layerStyle colors after {{var}} substitution', () => {
  const stops = (color: string) => ({
    type: 'linear' as const,
    angle: 90,
    stops: [
      { offset: 0, color },
      { offset: 1, color: '#000' },
    ],
  })
  const text = (color: string): Layer => ({ type: 'text', var: 't', x: 0, y: 0, font: 'Pretendard', size: 10, color })

  it.each(BAD_COLORS)('drops substituted %j', (c) => {
    const vars = { c }
    expect(layerStyle({ type: 'rect', fill: '{{c}}' }, ctx({ vars }))).not.toHaveProperty('backgroundColor')
    expect(layerStyle({ type: 'rect', fill: stops('{{c}}') }, ctx({ vars }))).not.toHaveProperty('backgroundImage')
    expect(layerStyle(text('{{c}}'), ctx({ vars }))).not.toHaveProperty('color')
  })

  it.each(GOOD_COLORS)('keeps substituted %j', (c) => {
    const vars = { c }
    expect(layerStyle({ type: 'rect', fill: '{{c}}' }, ctx({ vars })).backgroundColor).toBe(c)
    expect(layerStyle({ type: 'rect', fill: stops('{{c}}') }, ctx({ vars })).backgroundImage).toBe(
      `linear-gradient(90deg, ${c} 0%, #000 100%)`,
    )
    expect(layerStyle(text('{{c}}'), ctx({ vars })).color).toBe(c)
  })

  it('drops a literal that bypassed the schema', () => {
    expect(layerStyle({ type: 'rect', fill: stops('red 0%), url(http://example.com/x') }, ctx())).not.toHaveProperty('backgroundImage')
  })
})
