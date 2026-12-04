import { templateSlots, templateVars, type Layer, type TemplateDoc } from '@mintage/core/light'

import { t } from '../strings.ts'
import type { EditorState } from './state.ts'

export type Size = { w: number; h: number }

/** 복제한 레이어를 원본에서 이만큼 비켜 놓는다(문서 단위). */
export const DUPLICATE_OFFSET = 20

/** 레이어를 옮긴 새 레이어. 값은 정수로 둔다. */
export function moved(layer: Layer, dx: number, dy: number): Layer {
  const x = Math.round(('x' in layer ? (layer.x ?? 0) : 0) + dx)
  const y = Math.round(('y' in layer ? (layer.y ?? 0) : 0) + dy)
  return { ...layer, x, y } as Layer
}

/** 레이어의 이름(종류 · 이름). 이름이 없으면 변수·자리 이름으로 가린다. */
export function layerLabel(layer: Layer): string {
  const kind = t(`editor.layer.${layer.type}`)
  if (layer.name) return `${kind} · ${layer.name}`
  if (layer.type === 'text') return `${kind} · ${layer.var}`
  if (layer.type === 'device-frame' || (layer.type === 'image' && layer.slot)) return `${kind} · ${layer.slot}`
  return kind
}

const withLayers = (s: EditorState, layers: Layer[], selection: number[]): EditorState => ({
  ...s,
  template: { ...s.template, layers },
  selection,
})

/** 고른 레이어를 복제해 맨 앞에 놓고 복제본을 고른다. */
export function duplicateLayers(s: EditorState, picked: number[]): EditorState {
  const copies = picked.map((i) => moved(s.template.layers[i]!, DUPLICATE_OFFSET, DUPLICATE_OFFSET))
  const start = s.template.layers.length
  return withLayers(
    s,
    [...s.template.layers, ...copies],
    copies.map((_, k) => start + k),
  )
}

export function deleteLayers(s: EditorState, picked: number[]): EditorState {
  return withLayers(
    s,
    s.template.layers.filter((_, i) => !picked.includes(i)),
    [],
  )
}

/**
 * from 번째 레이어를 to 자리로 옮긴다(문서 순서 — 뒤가 앞). 고른 것은 같은 레이어를 따라간다.
 */
export function moveLayer(s: EditorState, from: number, to: number): EditorState {
  const layers = [...s.template.layers]
  if (from === to || !layers[from] || to < 0 || to >= layers.length) return s
  const [layer] = layers.splice(from, 1)
  layers.splice(to, 0, layer!)
  // 옮기기 전 번호 → 옮긴 뒤 번호.
  const order = s.template.layers.map((_, i) => i)
  order.splice(from, 1)
  order.splice(to, 0, from)
  const selection = s.selection.map((i) => order.indexOf(i)).filter((i) => i >= 0)
  return withLayers(s, layers, selection)
}

/** 레이어 하나를 바꾼다. 결과가 같으면 상태를 그대로 돌려줘 편집 기록에 남지 않게 한다. */
export function updateLayer(s: EditorState, index: number, change: (layer: Layer) => Layer): EditorState {
  const before = s.template.layers[index]
  if (!before) return s
  const after = change(before)
  if (JSON.stringify(after) === JSON.stringify(before)) return s
  return { ...s, template: { ...s.template, layers: s.template.layers.map((l, i) => (i === index ? after : l)) } }
}

/** 선택 필드를 값으로 바꾸거나(undefined 면) 지운 새 객체. 문서에 `"x": undefined` 가 남지 않게 한다. */
export function withField<T extends object>(obj: T, key: string, value: unknown): T {
  const next = { ...obj } as Record<string, unknown>
  if (value === undefined) delete next[key]
  else next[key] = value
  return next as T
}

function unique(base: string, taken: Set<string>): string {
  if (!taken.has(base)) return base
  for (let n = 2; ; n++) if (!taken.has(`${base}${n}`)) return `${base}${n}`
}

/** 템플릿이 아직 쓰지 않는 원본 자리 이름(image, image2, …). 이미 있는 자리 이름을 쓰면 그 캡처에 조용히 묶인다. */
export function freeSlotName(template: TemplateDoc, base = 'image'): string {
  return unique(base, new Set(templateSlots(template)))
}

export type NewLayer = 'text' | 'rect' | 'device-frame' | 'image-slot'

/** 새 레이어의 기본값. 문서 크기에 비례해 가운데 근처에 놓고, 변수·자리 이름은 템플릿에 없는 것으로 짓는다. */
export function newLayer(kind: NewLayer, template: TemplateDoc, doc: Size, font: string): Layer {
  const r = (v: number) => Math.round(v)
  switch (kind) {
    case 'text':
      return {
        type: 'text',
        var: unique('text', new Set(templateVars(template))),
        x: r(doc.w * 0.1),
        y: r(doc.h * 0.1),
        w: r(doc.w * 0.8),
        font,
        size: Math.max(12, r(doc.w / 15)),
        color: '#FFFFFF',
      }
    case 'rect':
      return { type: 'rect', x: r(doc.w * 0.3), y: r(doc.h * 0.4), w: r(doc.w * 0.4), h: r(doc.h * 0.2), fill: '#334155' }
    case 'device-frame':
      return {
        type: 'device-frame',
        slot: unique('screen', new Set(templateSlots(template))),
        x: r(doc.w * 0.15),
        y: r(doc.h * 0.2),
        h: r(doc.h * 0.7),
      }
    case 'image-slot': {
      const side = r(Math.min(doc.w, doc.h) * 0.3)
      return {
        type: 'image',
        slot: freeSlotName(template),
        x: r((doc.w - side) / 2),
        y: r((doc.h - side) / 2),
        w: side,
        h: side,
        fit: 'cover',
      }
    }
  }
}

/** 자산 그림 레이어. at 을 가운데로 둔다. 그림 비율을 모르므로 정사각 상자에 contain 으로 담는다. */
export function assetLayer(hash: string, name: string, at: { x: number; y: number }, doc: Size): Layer {
  const side = Math.round(Math.min(doc.w, doc.h) * 0.25)
  return {
    type: 'image',
    asset: hash,
    name,
    x: Math.round(at.x - side / 2),
    y: Math.round(at.y - side / 2),
    w: side,
    h: side,
    fit: 'contain',
  }
}

/** 레이어를 맨 앞에 더하고 고른다. */
export function addLayer(s: EditorState, layer: Layer): EditorState {
  return withLayers(s, [...s.template.layers, layer], [s.template.layers.length])
}
