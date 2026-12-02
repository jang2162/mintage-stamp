import { Resvg } from '@resvg/resvg-js'
import satori from 'satori'
import type { FontWeight } from 'satori'
import sharp from 'sharp'

import type { FontSet } from '../fonts.ts'
import type { DeviceSpec } from '../presets/types.ts'
import { templateSlots, templateVars } from '../template/schema.ts'
import type { Layer, TemplateDoc } from '../template/schema.ts'

export type RenderInput = {
  doc: TemplateDoc
  width: number
  height: number
  images: Record<string, Uint8Array>
  vars: Record<string, string>
  locale: string
  fonts: FontSet
  device?: DeviceSpec
}

export type MissingInputs = { slots: string[]; vars: string[] }

export class RenderError extends Error {
  readonly missing: MissingInputs
  constructor(message: string, missing: MissingInputs = { slots: [], vars: [] }) {
    super(message)
    this.name = 'RenderError'
    this.missing = missing
  }
}

// Satori 는 React 없이 { type, props } 객체 트리를 받는다.
type Node = { type: string; props: Record<string, unknown> & { style?: Record<string, unknown>; children?: unknown } }

const el = (type: string, style: Record<string, unknown>, extra: Record<string, unknown> = {}): Node => ({
  type,
  props: { style, ...extra },
})

const PLACEHOLDER = /\{\{\s*([^{}\s]+)\s*\}\}/g

function fill(value: string, vars: Record<string, string>): string {
  return value.replace(PLACEHOLDER, (_, name: string) => vars[name]!)
}

function isSvg(data: Uint8Array): boolean {
  const head = new TextDecoder().decode(data.subarray(0, 512)).trimStart()
  return head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))
}

async function dataUri(data: Uint8Array): Promise<string> {
  if (isSvg(data)) return `data:image/svg+xml;base64,${Buffer.from(data).toString('base64')}`
  const png = await sharp(data).png().toBuffer()
  return `data:image/png;base64,${png.toString('base64')}`
}

type Scale = { sx: number; sy: number; s: number }

async function layerNode(layer: Layer, input: RenderInput, k: Scale, uris: Map<string, string>): Promise<Node> {
  const { sx, sy, s } = k
  switch (layer.type) {
    case 'rect':
      return el('div', {
        position: 'absolute',
        left: (layer.x ?? 0) * sx,
        top: (layer.y ?? 0) * sy,
        width: layer.w === undefined ? input.width - (layer.x ?? 0) * sx : layer.w * sx,
        height: layer.h === undefined ? input.height - (layer.y ?? 0) * sy : layer.h * sy,
        backgroundColor: fill(layer.fill, input.vars),
        borderRadius: (layer.radius ?? 0) * s,
      })
    case 'image':
      return el(
        'img',
        {
          position: 'absolute',
          left: (layer.x ?? 0) * sx,
          top: (layer.y ?? 0) * sy,
          width: layer.w === undefined ? input.width - (layer.x ?? 0) * sx : layer.w * sx,
          height: layer.h === undefined ? input.height - (layer.y ?? 0) * sy : layer.h * sy,
          objectFit: layer.fit ?? 'contain',
          borderRadius: (layer.radius ?? 0) * s,
        },
        { src: uris.get(layer.slot) },
      )
    case 'text': {
      const value = input.vars[layer.var]!
      const families = input.fonts.resolve(layer.font, input.locale)
      input.fonts.assertCovers(value, families)
      const left = layer.x * sx
      return el(
        'div',
        {
          position: 'absolute',
          display: 'block',
          left,
          top: layer.y * sy,
          width: layer.w === undefined ? input.width - left : layer.w * sx,
          fontFamily: families.join(', '),
          fontSize: layer.size * s,
          fontWeight: layer.weight ?? 400,
          color: fill(layer.color ?? '#000000', input.vars),
          textAlign: layer.align ?? 'left',
          lineHeight: layer.lineHeight ?? 1.2,
          ...(layer.maxLines === undefined ? {} : { lineClamp: layer.maxLines }),
        },
        { children: value },
      )
    }
    case 'device-frame': {
      const device = input.device
      if (!device) throw new RenderError('device-frame 레이어를 그리려면 기기(device)가 필요합니다')
      // 프레임 바깥 상자는 기기 화면 비율을 따른다. 프레임 값(radius·bezel)은 화면 픽셀 단위라 같은 배율로 줄인다.
      const height = layer.h * sy
      const width = (height * device.width) / device.height
      const f = height / device.height
      const { radius, bezel, color } = device.frame
      return el(
        'div',
        {
          position: 'absolute',
          display: 'flex',
          left: layer.x * sx,
          top: layer.y * sy,
          width,
          height,
          boxSizing: 'border-box',
          padding: bezel * f,
          backgroundColor: color,
          borderRadius: radius * f,
        },
        {
          children: [
            el(
              'img',
              { width: '100%', height: '100%', objectFit: 'cover', borderRadius: Math.max(0, radius - bezel) * f },
              { src: uris.get(layer.slot) },
            ),
          ],
        },
      )
    }
  }
}

export async function renderTemplate(input: RenderInput): Promise<Uint8Array> {
  const { doc, width, height } = input
  const missing: MissingInputs = {
    slots: templateSlots(doc).filter((s) => input.images[s] === undefined),
    vars: templateVars(doc).filter((v) => input.vars[v] === undefined),
  }
  if (missing.slots.length > 0 || missing.vars.length > 0) {
    const names = [...missing.slots.map((s) => `이미지 ${s}`), ...missing.vars.map((v) => `변수 ${v}`)]
    throw new RenderError(`렌더에 필요한 값이 없습니다: ${names.join(', ')}`, missing)
  }

  const [docW, docH] = doc.size ?? [width, height]
  const sx = width / docW
  const sy = height / docH
  const scale: Scale = { sx, sy, s: Math.min(sx, sy) }

  const uris = new Map<string, string>()
  for (const slot of templateSlots(doc)) uris.set(slot, await dataUri(input.images[slot]!))

  const children: Node[] = []
  for (const layer of doc.layers) children.push(await layerNode(layer, input, scale, uris))

  const root = el('div', { display: 'flex', position: 'relative', width, height }, { children })
  const svg = await satori(root, {
    width,
    height,
    fonts: input.fonts.faces().map((f) => ({ name: f.name, data: Buffer.from(f.data), weight: f.weight as FontWeight, style: f.style })),
  })
  const png = new Resvg(svg, { fitTo: { mode: 'width', value: width }, font: { loadSystemFonts: false } }).render().asPng()
  return new Uint8Array(png)
}
