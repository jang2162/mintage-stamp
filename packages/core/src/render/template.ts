import { Resvg } from '@resvg/resvg-js'
import satori from 'satori'
import type { FontWeight } from 'satori'
import sharp from 'sharp'

import type { FontSet } from '../fonts.ts'
import type { DeviceSpec } from '../presets/types.ts'
import { templateAssets, templateSlots, templateVars } from '../template/schema.ts'
import type { Layer, TemplateDoc } from '../template/schema.ts'
import { deviceScreenStyle, invalidColors, layerStyle } from '../template/style.ts'
import type { Style, StyleContext } from '../template/style.ts'

export type RenderInput = {
  doc: TemplateDoc
  width: number
  height: number
  images: Record<string, Uint8Array>
  vars: Record<string, string>
  locale: string
  fonts: FontSet
  device?: DeviceSpec
  /** 템플릿에 박힌 그림. 키는 sha256. */
  assets?: Record<string, { bytes: Uint8Array; contentType: string }>
  /** 편집기 미리보기: 빠진 원본은 회색 자리표시, 빠진 문구는 빈 글자로 그리고 missing 으로 알린다. */
  preview?: boolean
}

export type MissingInputs = { slots: string[]; vars: string[] }

export type RenderResult = { png: Uint8Array; missing: MissingInputs }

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

const PLACEHOLDER_COLOR = '#475569'

function isSvg(data: Uint8Array): boolean {
  const head = new TextDecoder().decode(data.subarray(0, 512)).trimStart()
  return head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))
}

async function dataUri(data: Uint8Array): Promise<string> {
  if (isSvg(data)) return `data:image/svg+xml;base64,${Buffer.from(data).toString('base64')}`
  const png = await sharp(data).png().toBuffer()
  return `data:image/png;base64,${png.toString('base64')}`
}

/** 그림 자리: data URI 가 있으면 img, 없으면(미리보기의 빠진 원본) 같은 상자를 회색으로 칠한 div. */
function picture(style: Style, uri: string | undefined): Node {
  if (uri !== undefined) return el('img', style, { src: uri })
  const { objectFit: _, ...box } = style
  return el('div', { ...box, backgroundColor: PLACEHOLDER_COLOR })
}

function layerNode(
  layer: Layer,
  input: RenderInput,
  ctx: StyleContext,
  slotUris: Map<string, string>,
  assetUris: Map<string, string>,
): Node {
  switch (layer.type) {
    case 'rect':
      return el('div', layerStyle(layer, ctx))
    case 'image':
      return picture(layerStyle(layer, ctx), layer.slot !== undefined ? slotUris.get(layer.slot) : assetUris.get(layer.asset))
    case 'text': {
      const value = input.vars[layer.var] ?? ''
      input.fonts.assertCovers(value, ctx.fontFamilies(layer))
      return el('div', layerStyle(layer, ctx), { children: value })
    }
    case 'device-frame':
      return el('div', layerStyle(layer, ctx), { children: [picture(deviceScreenStyle(layer, ctx), slotUris.get(layer.slot))] })
  }
}

export async function renderTemplate(input: RenderInput): Promise<RenderResult> {
  const { doc, width, height } = input
  const missing: MissingInputs = {
    slots: templateSlots(doc).filter((s) => input.images[s] === undefined),
    vars: templateVars(doc).filter((v) => input.vars[v] === undefined),
  }
  if (!input.preview && (missing.slots.length > 0 || missing.vars.length > 0)) {
    const names = [...missing.slots.map((s) => `원본 ${s}`), ...missing.vars.map((v) => `변수 ${v}`)]
    throw new RenderError(`렌더에 필요한 값이 없습니다: ${names.join(', ')}`, missing)
  }
  // 치환한 색이 색 문법에 맞지 않으면 layerStyle 이 버린다. 작업은 거절하고, 미리보기는 그 변수를 빠진 문구처럼 알린다.
  const badColors = invalidColors(doc, input.vars)
  if (badColors.literal) throw new RenderError('템플릿의 색상 값이 올바르지 않습니다')
  if (badColors.vars.length > 0) {
    if (!input.preview) {
      throw new RenderError(`색상으로 쓸 수 없는 변수 값입니다: ${badColors.vars.join(', ')}`, { slots: [], vars: badColors.vars })
    }
    missing.vars = [...new Set([...missing.vars, ...badColors.vars])].sort()
  }
  // 자산은 템플릿 저장 때 있는지 확인한 값이라 빠졌으면 미리보기여도 서버 쪽 결함이다. 자리표시로 덮지 않는다.
  const missingAssets = templateAssets(doc).filter((a) => input.assets?.[a] === undefined)
  if (missingAssets.length > 0) throw new RenderError(`템플릿에 사용한 파일이 없습니다: ${missingAssets.join(', ')}`)
  if (doc.layers.some((l) => l.type === 'device-frame') && !input.device) {
    throw new RenderError('device-frame 레이어를 그리려면 기기(device)가 필요합니다')
  }

  const [docW, docH] = doc.size ?? [width, height]
  const ctx: StyleContext = {
    scale: { x: width / docW, y: height / docH },
    out: { w: width, h: height },
    vars: input.vars,
    ...(input.device
      ? {
          deviceAspect: input.device.width / input.device.height,
          deviceFrame: { height: input.device.height, ...input.device.frame },
        }
      : {}),
    fontFamilies: (layer) => input.fonts.resolve(layer.font, input.locale),
  }

  const slotUris = new Map<string, string>()
  for (const slot of templateSlots(doc)) {
    const data = input.images[slot]
    if (data !== undefined) slotUris.set(slot, await dataUri(data))
  }
  const assetUris = new Map<string, string>()
  for (const hash of templateAssets(doc)) assetUris.set(hash, await dataUri(input.assets![hash]!.bytes))

  const children = doc.layers.map((layer) => layerNode(layer, input, ctx, slotUris, assetUris))

  const root = el('div', { display: 'flex', position: 'relative', width, height }, { children })
  const svg = await satori(root, {
    width,
    height,
    fonts: input.fonts.faces().map((f) => ({ name: f.name, data: Buffer.from(f.data), weight: f.weight as FontWeight, style: f.style })),
  })
  const png = new Resvg(svg, { fitTo: { mode: 'width', value: width }, font: { loadSystemFonts: false } }).render().asPng()
  return { png: new Uint8Array(png), missing }
}
