import { readFileSync } from 'node:fs'

import sharp from 'sharp'

import { FontSet, MissingGlyphError, loadBundledFonts, parseFontFile } from '../src/fonts.ts'
import { builtinPresets } from '../src/presets/data.ts'
import { RenderError, renderTemplate } from '../src/render/template.ts'
import type { RenderInput } from '../src/render/template.ts'
import { builtinTemplates } from '../src/template/builtin.ts'
import { layerStyle } from '../src/template/style.ts'
import { BAD_COLORS } from './colors.ts'
import type { LinearGradient, TemplateDoc } from '../src/template/schema.ts'

const fixture = (p: string) => new Uint8Array(readFileSync(new URL(`./fixtures/${p}`, import.meta.url)))

const images = {
  logoSvg: fixture('images/logo.svg'),
  logoPng: fixture('images/logo.png'),
  screen: fixture('images/screen-portrait.png'),
  wide: fixture('images/wide.png'),
}

const fonts = new FontSet(await loadBundledFonts())

async function rgba(png: Uint8Array, x: number, y: number): Promise<[number, number, number, number]> {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const i = (y * info.width + x) * info.channels
  return [data[i]!, data[i + 1]!, data[i + 2]!, data[i + 3]!]
}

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
    const { png } = await renderTemplate(banner())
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
    const { png } = await renderTemplate(banner({ doc, images: { logo: images.logoPng }, vars: {} }))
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
      renderTemplate(banner({ doc: doc(fit), width: 400, height: 400, images: { wide: images.wide }, vars: {} })).then((r) => r.png)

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
    const { png } = await renderTemplate(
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
    const { png: a } = await renderTemplate(banner())
    const { png: b } = await renderTemplate(banner())
    expect(Buffer.compare(a, b)).toBe(0)
    const chunks = pngChunks(a)
    expect(chunks[0]).toBe('IHDR')
    for (const banned of ['tIME', 'tEXt', 'iTXt', 'zTXt', 'eXIf']) expect(chunks).not.toContain(banned)
  })

  it.each(['iphone-6.9', 'ipad-13'])('appstore-frame centers the device frame on %s', async (id) => {
    const device = builtinPresets.get('appstore')!.devices![id]!
    const { png } = await renderTemplate({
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

  const square = (layers: TemplateDoc['layers'], over: Partial<RenderInput> = {}) =>
    renderTemplate(banner({ doc: { size: [400, 400], layers }, width: 400, height: 400, images: {}, vars: {}, ...over }))

  it('rotated rect pixel lands where layerStyle says', async () => {
    const rect = { type: 'rect', x: 100, y: 150, w: 200, h: 100, fill: '#ff0000', rotate: 30 } as const
    const style = layerStyle(rect, { scale: { x: 1, y: 1 }, out: { w: 400, h: 400 }, vars: {}, fontFamilies: () => [] })
    expect(style.transformOrigin).toBe('center')
    const deg = Number(/^rotate\((-?[\d.]+)deg\)$/.exec(String(style.transform))![1])
    const { png } = await square([{ type: 'rect', fill: '#ffffff' }, rect])
    // 중심(200,200)을 기준으로 오른쪽 아래 꼭짓점(+100,+50)을 시계 방향으로 돌린 자리.
    const rad = (deg * Math.PI) / 180
    const corner = (k: number): [number, number] => {
      const [dx, dy] = [100 * k, 50 * k]
      return [Math.round(200 + dx * Math.cos(rad) - dy * Math.sin(rad)), Math.round(200 + dx * Math.sin(rad) + dy * Math.cos(rad))]
    }
    expect(await pixel(png, ...corner(0.94))).toEqual([255, 0, 0])
    expect(await pixel(png, ...corner(1.06))).toEqual([255, 255, 255])
    // 돌리지 않았다면 칠해졌을 꼭짓점 근처(296,246)는 비어 있다.
    expect(await pixel(png, 296, 246)).toEqual([255, 255, 255])
  })

  it('gradient renders both end colors', async () => {
    const fill: LinearGradient = {
      type: 'linear',
      angle: 90,
      stops: [
        { offset: 0, color: '#ff0000' },
        { offset: 1, color: '#0000ff' },
      ],
    }
    const { png } = await square([{ type: 'rect', fill }])
    const [l, r] = [await pixel(png, 1, 200), await pixel(png, 398, 200)]
    expect(l[0]).toBeGreaterThan(240)
    expect(l[2]).toBeLessThan(15)
    expect(r[2]).toBeGreaterThan(240)
    expect(r[0]).toBeLessThan(15)
  })

  it('opacity halves alpha', async () => {
    const { png } = await square([{ type: 'rect', fill: '#000000', opacity: 0.5 }])
    const [, , , a] = await rgba(png, 200, 200)
    expect(Math.abs(a - 128)).toBeLessThanOrEqual(2)
  })

  it('asset image renders', async () => {
    const hash = 'a'.repeat(64)
    const { png } = await square(
      [
        { type: 'rect', fill: '#ffffff' },
        { type: 'image', asset: hash, x: 100, y: 100, w: 200, h: 200, fit: 'cover' },
      ],
      {
        assets: { [hash]: { bytes: images.wide, contentType: 'image/png' } },
      },
    )
    expect(await pixel(png, 200, 200)).toEqual([255, 0, 0])
    expect(await pixel(png, 50, 50)).toEqual([255, 255, 255])
  })

  it('missing asset fails even in preview', async () => {
    const layers = [{ type: 'image', asset: 'b'.repeat(64) }] as const
    await expect(square([...layers])).rejects.toBeInstanceOf(RenderError)
    await expect(square([...layers], { preview: true })).rejects.toBeInstanceOf(RenderError)
  })

  it('preview draws placeholder and reports missing', async () => {
    const { png, missing } = await renderTemplate(banner({ images: {}, vars: {}, preview: true }))
    expect(missing).toEqual({ slots: ['logo'], vars: ['brand.background', 'brand.foreground', 'title'] })
    // banner-basic 의 logo 자리(문서 60,60~240,240 → 출력 64,64~256,256)는 회색 자리표시다.
    expect(await pixel(png, 160, 160)).toEqual([0x47, 0x55, 0x69])
  })

  it('preview draws placeholder inside device frame', async () => {
    const device = builtinPresets.get('appstore')!.devices!['iphone-6.9']!
    const { png, missing } = await renderTemplate({
      doc: builtinTemplates['builtin/appstore-frame']!,
      width: device.width,
      height: device.height,
      images: {},
      vars: {},
      locale: 'en',
      fonts,
      device,
      preview: true,
    })
    expect(missing).toEqual({ slots: ['screen'], vars: ['title'] })
    const y = Math.round((device.height * (560 + 1050)) / 2796)
    expect(await pixel(png, Math.round(device.width / 2), y)).toEqual([0x47, 0x55, 0x69])
  })

  it('non-preview still throws on missing var', async () => {
    const error = await renderTemplate(
      banner({ vars: { 'brand.background': '#ffffff', 'brand.foreground': '#111111' }, preview: false }),
    ).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(RenderError)
    expect((error as RenderError).missing).toEqual({ slots: [], vars: ['title'] })
  })

  it('complete input reports nothing missing', async () => {
    expect((await renderTemplate(banner())).missing).toEqual({ slots: [], vars: [] })
  })

  describe('colors never make the renderer fetch', () => {
    const fetchSpy = vi.fn(async () => new Response(new Uint8Array(), { status: 200 }))
    beforeEach(() => vi.stubGlobal('fetch', fetchSpy))
    afterEach(() => {
      vi.unstubAllGlobals()
      fetchSpy.mockClear()
    })
    const gradient = (color: string): TemplateDoc['layers'] => [
      {
        type: 'rect',
        fill: {
          type: 'linear',
          angle: 0,
          stops: [
            { offset: 0, color },
            { offset: 1, color: '#000000' },
          ],
        },
      },
    ]
    const URL_STOP = 'red 0%), url(http://example.com/x'

    it.each(BAD_COLORS.filter((c) => c !== ''))('substituted %j fails the job with RenderError naming the var', async (c) => {
      const error = await square(gradient('{{c}}'), { vars: { c } }).catch((e: unknown) => e)
      expect(error).toBeInstanceOf(RenderError)
      expect((error as RenderError).missing.vars).toEqual(['c'])
      expect(fetchSpy).not.toHaveBeenCalled()
    })

    it('preview reports a substituted bad color as an invalid var and still renders', async () => {
      const { missing } = await square([...gradient('{{c}}'), { type: 'rect', x: 0, y: 0, w: 10, h: 10, fill: '{{d}}' }], {
        vars: { c: URL_STOP, d: 'url(http://example.com/y)' },
        preview: true,
      })
      expect(missing).toEqual({ slots: [], vars: ['c', 'd'] })
      expect(fetchSpy).not.toHaveBeenCalled()
    })

    it('a literal bad color that bypassed the schema fails even in preview', async () => {
      await expect(square(gradient(URL_STOP))).rejects.toBeInstanceOf(RenderError)
      await expect(square(gradient(URL_STOP), { preview: true })).rejects.toBeInstanceOf(RenderError)
      expect(fetchSpy).not.toHaveBeenCalled()
    })

    it('legit colors via {{var}} render', async () => {
      const { png } = await square([{ type: 'rect', fill: '{{c}}' }], { vars: { c: 'rgb(255, 0, 0)' } })
      expect(await pixel(png, 200, 200)).toEqual([255, 0, 0])
      expect(fetchSpy).not.toHaveBeenCalled()
    })
  })
})
