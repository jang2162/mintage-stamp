import { readFileSync } from 'node:fs'

import sharp from 'sharp'

import { FontSet, MissingGlyphError, loadBundledFonts, parseFontFile } from '../src/fonts.ts'
import { builtinPresets } from '../src/presets/data.ts'
import { RenderError, renderTemplate } from '../src/render/template.ts'
import type { RenderInput } from '../src/render/template.ts'
import { builtinTemplates } from '../src/template/builtin.ts'
import type { TemplateDoc } from '../src/template/schema.ts'

const fixture = (p: string) => new Uint8Array(readFileSync(new URL(`./fixtures/${p}`, import.meta.url)))

const images = {
  logoSvg: fixture('images/logo.svg'),
  logoPng: fixture('images/logo.png'),
  screen: fixture('images/screen-portrait.png'),
  wide: fixture('images/wide.png'),
}

const fonts = new FontSet(await loadBundledFonts())

async function pixel(png: Uint8Array, x: number, y: number): Promise<[number, number, number]> {
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const i = (y * info.width + x) * info.channels
  return [data[i]!, data[i + 1]!, data[i + 2]!]
}

function pngChunks(png: Uint8Array): string[] {
  const types: string[] = []
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  for (let off = 8; off < png.length;) {
    const len = view.getUint32(off)
    types.push(String.fromCharCode(...png.subarray(off + 4, off + 8)))
    off += 12 + len
  }
  return types
}

const banner = (over: Partial<RenderInput> = {}): RenderInput => ({
  doc: builtinTemplates['builtin/banner-basic']!,
  width: 1280,
  height: 320,
  images: { logo: images.logoSvg },
  vars: { title: '한눈에 정리 Hello', 'brand.background': '#ffffff', 'brand.foreground': '#111111' },
  locale: 'ko',
  fonts,
  ...over,
})

describe('renderTemplate', () => {
  it('renders banner at requested size', async () => {
    const png = await renderTemplate(banner())
    const meta = await sharp(png).metadata()
    expect([meta.format, meta.width, meta.height]).toEqual(['png', 1280, 320])
  })

  it('scales doc size to output size', async () => {
    const doc: TemplateDoc = {
      size: [640, 160],
      layers: [
        { type: 'rect', fill: '#ffffff' },
        { type: 'rect', x: 320, y: 0, w: 320, h: 160, fill: '#0000ff' },
        { type: 'image', slot: 'logo', x: 20, y: 20, w: 120, h: 120, fit: 'contain' },
      ],
    }
    const png = await renderTemplate(banner({ doc, images: { logo: images.logoPng }, vars: {} }))
    const meta = await sharp(png).metadata()
    expect([meta.width, meta.height]).toEqual([1280, 320])
    // 문서 좌표 x=320 은 출력에서 x=640 이다.
    expect(await pixel(png, 630, 160)).toEqual([255, 255, 255])
    expect(await pixel(png, 650, 160)).toEqual([0, 0, 255])
  })

  describe('image layer keeps aspect ratio', () => {
    const doc = (fit: 'cover' | 'contain'): TemplateDoc => ({
      size: [400, 400],
      layers: [
        { type: 'rect', fill: '#ffffff' },
        { type: 'image', slot: 'wide', x: 100, y: 100, w: 200, h: 200, fit },
      ],
    })
    const render = (fit: 'cover' | 'contain') =>
      renderTemplate(banner({ doc: doc(fit), width: 400, height: 400, images: { wide: images.wide }, vars: {} }))

    it('cover crops to fill the slot', async () => {
      const png = await render('cover')
      for (const [x, y] of [
        [102, 102],
        [297, 102],
        [102, 297],
        [297, 297],
      ] as const) {
        expect(await pixel(png, x, y)).toEqual([255, 0, 0])
      }
    })

    it('contain leaves margins above and below', async () => {
      const png = await render('contain')
      expect(await pixel(png, 200, 102)).toEqual([255, 255, 255])
      expect(await pixel(png, 200, 297)).toEqual([255, 255, 255])
      expect(await pixel(png, 200, 200)).toEqual([255, 0, 0])
    })
  })

  it('banner title takes brand.foreground', async () => {
    const png = await renderTemplate(
      banner({
        vars: { title: 'MMMMMMMM', 'brand.background': '#000000', 'brand.foreground': '#ffffff' },
        images: { logo: images.logoPng },
      }),
    )
    const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true })
    // 제목 영역(문서 x≥280, y 100~200)에 전경색 픽셀이 있어야 한다.
    let light = 0
    for (let y = Math.round((110 * info.height) / 300); y < Math.round((180 * info.height) / 300); y++) {
      for (let x = Math.round((300 * info.width) / 1200); x < info.width; x++) {
        const i = (y * info.width + x) * info.channels
        if (data[i]! > 200 && data[i + 1]! > 200 && data[i + 2]! > 200) light++
      }
    }
    expect(light).toBeGreaterThan(100)
  })

  it('fails on missing var', async () => {
    const error = await renderTemplate(banner({ vars: { 'brand.background': '#ffffff', 'brand.foreground': '#111111' } })).catch(
      (e: unknown) => e,
    )
    expect(error).toBeInstanceOf(RenderError)
    expect((error as RenderError).missing).toEqual({ slots: [], vars: ['title'] })
  })

  it('fails on missing slot image', async () => {
    const error = await renderTemplate(banner({ images: {} })).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(RenderError)
    expect((error as RenderError).missing).toEqual({ slots: ['logo'], vars: [] })
  })

  it('fails on missing glyph', async () => {
    // 템플릿이 고른 이름(Pretendard)으로 라틴 전용 글꼴만 준다.
    const latinOnly = parseFontFile('Pretendard', fixture('fonts/inter-latin-400-normal.woff'))
    const device = builtinPresets.get('appstore')!.devices!['iphone-6.9']!
    const error = await renderTemplate({
      doc: builtinTemplates['builtin/appstore-frame']!,
      width: device.width,
      height: device.height,
      images: { screen: images.screen },
      vars: { title: '日本語' },
      locale: 'ja',
      fonts: new FontSet([latinOnly]),
      device,
    }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(MissingGlyphError)
  })

  it('same input same bytes, without time or text chunks', async () => {
    const a = await renderTemplate(banner())
    const b = await renderTemplate(banner())
    expect(Buffer.compare(a, b)).toBe(0)
    const chunks = pngChunks(a)
    expect(chunks[0]).toBe('IHDR')
    for (const banned of ['tIME', 'tEXt', 'iTXt', 'zTXt', 'eXIf']) expect(chunks).not.toContain(banned)
  })

  it.each(['iphone-6.9', 'ipad-13'])('appstore-frame centers the device frame on %s', async (id) => {
    const device = builtinPresets.get('appstore')!.devices![id]!
    const png = await renderTemplate({
      doc: builtinTemplates['builtin/appstore-frame']!,
      width: device.width,
      height: device.height,
      images: { screen: images.screen },
      vars: { title: 'Hello' },
      locale: 'en',
      fonts,
      device,
    })
    const meta = await sharp(png).metadata()
    expect([meta.width, meta.height]).toEqual([device.width, device.height])
    // 프레임 세로 가운데 줄에서 배경(#f2f4f6)이 아닌 첫·끝 픽셀을 찾는다.
    const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    const y = Math.round((device.height * (560 + 1050)) / 2796)
    const isBg = (x: number) => {
      const i = (y * info.width + x) * info.channels
      return data[i] === 0xf2 && data[i + 1] === 0xf4 && data[i + 2] === 0xf6
    }
    let left = 0
    while (isBg(left)) left++
    let right = info.width - 1
    while (isBg(right)) right--
    expect(left).toBeGreaterThan(0)
    expect(Math.abs(left - (info.width - 1 - right))).toBeLessThanOrEqual(1)
    // 화면 이미지가 프레임 안에 들어 있다.
    expect(await pixel(png, Math.round(info.width / 2), y)).toEqual([0x00, 0xc8, 0x53])
  })
})
