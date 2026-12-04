import { z } from 'zod'

import { COLOR_RULE, isCssColor } from './color.ts'

export type FontRef = string | string[] | Record<string, string | string[]>

/** 모든 레이어에 붙는 필드. rotate 는 도·시계 방향·레이어 중심 기준. locked 는 편집기만 보고 렌더러는 무시한다. */
export type LayerCommon = { rotate?: number; opacity?: number; name?: string; locked?: boolean }

export type LinearGradient = { type: 'linear'; angle: number; stops: { offset: number; color: string }[] }
export type Fill = string | LinearGradient

export type RectLayer = LayerCommon & { type: 'rect'; x?: number; y?: number; w?: number; h?: number; fill: Fill; radius?: number }

type ImageBox = LayerCommon & {
  type: 'image'
  x?: number
  y?: number
  w?: number
  h?: number
  fit?: 'cover' | 'contain'
  radius?: number
}
/** slot 은 원본 자리, asset 은 프로젝트 자산의 sha256. 둘 중 정확히 하나. */
export type ImageLayer = (ImageBox & { slot: string; asset?: never }) | (ImageBox & { asset: string; slot?: never })

export type TextLayer = LayerCommon & {
  type: 'text'
  var: string
  x: number
  y: number
  w?: number
  font: FontRef
  size: number
  weight?: 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900
  color?: string
  align?: 'left' | 'center' | 'right'
  lineHeight?: number
  maxLines?: number
}

export type DeviceFrameLayer = LayerCommon & { type: 'device-frame'; slot: string; x: number; y: number; h: number }

export type Layer = RectLayer | ImageLayer | TextLayer | DeviceFrameLayer

export type TemplateDoc = { size?: [number, number]; layers: Layer[] }

export type TemplateIssue = { path: string; message: string }

export class TemplateError extends Error {
  readonly issues: TemplateIssue[]
  constructor(issues: TemplateIssue[]) {
    super(`템플릿이 올바르지 않습니다:\n${issues.map((i) => `- ${i.path}: ${i.message}`).join('\n')}`)
    this.name = 'TemplateError'
    this.issues = issues
  }
}

const num = z.number()
const fontName = z.union([z.string(), z.array(z.string()).min(1)])
const fontRef = z.union([fontName, z.record(z.string(), fontName)])

const common = {
  rotate: num.optional(),
  opacity: num.min(0).max(1).optional(),
  name: z.string().optional(),
  locked: z.boolean().optional(),
}

const HAS_VAR = /\{\{\s*[^{}\s]+\s*\}\}/
/** 색 값. {{var}} 가 든 값은 치환한 뒤 layerStyle 이 같은 문법으로 거른다. */
const colorString = z.string().refine((v) => HAS_VAR.test(v) || isCssColor(v), COLOR_RULE)

const linearGradient = z.strictObject({
  type: z.literal('linear'),
  angle: num,
  stops: z.array(z.strictObject({ offset: num.min(0).max(1), color: colorString })).min(2),
})

const SHA256 = /^[0-9a-f]{64}$/

const rect = z.strictObject({
  ...common,
  type: z.literal('rect'),
  x: num.optional(),
  y: num.optional(),
  w: num.optional(),
  h: num.optional(),
  fill: z.union([colorString, linearGradient]),
  radius: num.optional(),
})

const image = z
  .strictObject({
    ...common,
    type: z.literal('image'),
    slot: z.string().optional(),
    asset: z.string().regex(SHA256, 'sha256 16진수 64자여야 합니다').optional(),
    x: num.optional(),
    y: num.optional(),
    w: num.optional(),
    h: num.optional(),
    fit: z.enum(['cover', 'contain']).optional(),
    radius: num.optional(),
  })
  .refine((l) => (l.slot === undefined) !== (l.asset === undefined), 'slot 과 asset 중 정확히 하나가 있어야 합니다')

const text = z.strictObject({
  ...common,
  type: z.literal('text'),
  var: z.string(),
  x: num,
  y: num,
  w: num.optional(),
  font: fontRef,
  size: num.positive(),
  weight: z
    .union([
      z.literal(100),
      z.literal(200),
      z.literal(300),
      z.literal(400),
      z.literal(500),
      z.literal(600),
      z.literal(700),
      z.literal(800),
      z.literal(900),
    ])
    .optional(),
  color: colorString.optional(),
  align: z.enum(['left', 'center', 'right']).optional(),
  lineHeight: num.positive().optional(),
  maxLines: z.number().int().positive().optional(),
})

const deviceFrame = z.strictObject({
  ...common,
  type: z.literal('device-frame'),
  slot: z.string(),
  x: num,
  y: num,
  h: num.positive(),
})

const templateSchema = z.strictObject({
  size: z.tuple([num.positive(), num.positive()]).optional(),
  layers: z.array(z.discriminatedUnion('type', [rect, image, text, deviceFrame])),
})

export function parseTemplate(json: unknown): TemplateDoc {
  const parsed = templateSchema.safeParse(json)
  if (!parsed.success) {
    throw new TemplateError(parsed.error.issues.map((i) => ({ path: i.path.map(String).join('.'), message: i.message })))
  }
  return parsed.data as TemplateDoc
}

export function templateSlots(doc: TemplateDoc): string[] {
  const slots = new Set<string>()
  for (const l of doc.layers) {
    if ((l.type === 'image' || l.type === 'device-frame') && l.slot !== undefined) slots.add(l.slot)
  }
  return [...slots].sort()
}

export function templateAssets(doc: TemplateDoc): string[] {
  const assets = new Set<string>()
  for (const l of doc.layers) if (l.type === 'image' && l.asset !== undefined) assets.add(l.asset)
  return [...assets].sort()
}

const PLACEHOLDER = /\{\{\s*([^{}\s]+)\s*\}\}/g

export function templateVars(doc: TemplateDoc): string[] {
  const vars = new Set<string>()
  const scan = (s: string | undefined) => {
    for (const m of s?.matchAll(PLACEHOLDER) ?? []) vars.add(m[1])
  }
  for (const l of doc.layers) {
    if (l.type === 'rect') {
      if (typeof l.fill === 'string') scan(l.fill)
      else for (const stop of l.fill.stops) scan(stop.color)
    }
    if (l.type === 'text') {
      vars.add(l.var)
      scan(l.color)
    }
  }
  return [...vars].sort()
}
