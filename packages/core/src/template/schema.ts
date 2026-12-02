import { z } from 'zod'

export type FontRef = string | string[] | Record<string, string | string[]>

export type Layer =
  | { type: 'rect'; x?: number; y?: number; w?: number; h?: number; fill: string; radius?: number }
  | {
      type: 'image'
      slot: string
      x?: number
      y?: number
      w?: number
      h?: number
      fit?: 'cover' | 'contain'
      radius?: number
    }
  | {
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
  | { type: 'device-frame'; slot: string; x: number; y: number; h: number }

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

const rect = z.strictObject({
  type: z.literal('rect'),
  x: num.optional(),
  y: num.optional(),
  w: num.optional(),
  h: num.optional(),
  fill: z.string(),
  radius: num.optional(),
})

const image = z.strictObject({
  type: z.literal('image'),
  slot: z.string(),
  x: num.optional(),
  y: num.optional(),
  w: num.optional(),
  h: num.optional(),
  fit: z.enum(['cover', 'contain']).optional(),
  radius: num.optional(),
})

const text = z.strictObject({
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
  color: z.string().optional(),
  align: z.enum(['left', 'center', 'right']).optional(),
  lineHeight: num.positive().optional(),
  maxLines: z.number().int().positive().optional(),
})

const deviceFrame = z.strictObject({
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
    if (l.type === 'image' || l.type === 'device-frame') slots.add(l.slot)
  }
  return [...slots].sort()
}

const PLACEHOLDER = /\{\{\s*([^{}\s]+)\s*\}\}/g

export function templateVars(doc: TemplateDoc): string[] {
  const vars = new Set<string>()
  const scan = (s: string | undefined) => {
    for (const m of s?.matchAll(PLACEHOLDER) ?? []) vars.add(m[1])
  }
  for (const l of doc.layers) {
    if (l.type === 'rect') scan(l.fill)
    if (l.type === 'text') {
      vars.add(l.var)
      scan(l.color)
    }
  }
  return [...vars].sort()
}
