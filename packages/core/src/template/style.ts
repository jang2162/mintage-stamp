// 레이어 → CSS 스타일. 렌더러(Satori)와 웹 편집기 캔버스가 이 함수 하나를 같이 써야 둘의 그림이 갈라지지 않는다.
// @mintage/core/light 로 나가므로 fontkit·sharp·satori 를 가져오지 않는다.
import { isCssColor } from './color.ts'
import type { DeviceFrameLayer, Fill, Layer, TemplateDoc, TextLayer } from './schema.ts'

export type StyleContext = {
  /** 문서 좌표 → 출력 픽셀 배율. 모서리·글자 크기는 둘 중 작은 쪽을 쓴다. */
  scale: { x: number; y: number }
  /** 출력 크기. w·h 를 생략한 레이어는 여기까지 채운다. */
  out: { w: number; h: number }
  /** {{var}} 치환 값. 없는 이름은 빈 문자열이 된다(렌더러는 미리보기가 아니면 그 전에 거절한다). */
  vars: Record<string, string>
  /** 기기 화면의 너비/높이. device-frame 레이어에 필요하다. */
  deviceAspect?: number
  /** 기기 프레임. 값은 기기 화면 픽셀 단위이고 height 는 기기 화면 높이다. 없으면 베젤 없이 바깥 상자만 그린다. */
  deviceFrame?: { height: number; radius: number; bezel: number; color: string }
  /** 이미 언어별로 해석한 글꼴 이름 목록(resolveFontNames). */
  fontFamilies: (layer: TextLayer) => string[]
}

export type Style = Record<string, string | number>

const PLACEHOLDER = /\{\{\s*([^{}\s]+)\s*\}\}/g

function subst(value: string, vars: Record<string, string>): string {
  return value.replace(PLACEHOLDER, (_, name: string) => vars[name] ?? '')
}

/** 치환한 색. 색 문법(isCssColor)에 맞지 않으면 undefined — CSS 에 넣지 않는다(렌더러가 url() 등을 가져가지 않게). */
function color(value: string, vars: Record<string, string>): string | undefined {
  const out = subst(value, vars)
  return isCssColor(out) ? out : undefined
}

function fillStyle(fill: Fill, vars: Record<string, string>): Style {
  if (typeof fill === 'string') {
    const c = color(fill, vars)
    return c === undefined ? {} : { backgroundColor: c }
  }
  const stops: string[] = []
  for (const s of fill.stops) {
    const c = color(s.color, vars)
    if (c === undefined) return {}
    stops.push(`${c} ${s.offset * 100}%`)
  }
  return { backgroundImage: `linear-gradient(${fill.angle}deg, ${stops.join(', ')})` }
}

/**
 * 치환한 뒤 색 문법에 맞지 않아 layerStyle 이 버리는 색. vars 는 그런 색 값에 든 {{var}} 이름(정렬),
 * literal 은 변수 없이 적힌 값이 틀린 경우(스키마를 거치지 않은 문서)다.
 */
export function invalidColors(doc: TemplateDoc, vars: Record<string, string>): { vars: string[]; literal: boolean } {
  const names = new Set<string>()
  let literal = false
  const check = (value: string | undefined) => {
    if (value === undefined || color(value, vars) !== undefined) return
    const used = [...value.matchAll(PLACEHOLDER)].map((m) => m[1]!)
    if (used.length === 0) literal = true
    for (const n of used) names.add(n)
  }
  for (const l of doc.layers) {
    if (l.type === 'rect') {
      if (typeof l.fill === 'string') check(l.fill)
      else for (const stop of l.fill.stops) check(stop.color)
    }
    if (l.type === 'text') check(l.color)
  }
  return { vars: [...names].sort(), literal }
}

function commonStyle(layer: Layer): Style {
  const style: Style = {}
  if (layer.rotate !== undefined && layer.rotate !== 0) {
    style.transform = `rotate(${layer.rotate}deg)`
    style.transformOrigin = 'center'
  }
  if (layer.opacity !== undefined) style.opacity = layer.opacity
  return style
}

function deviceBox(layer: DeviceFrameLayer, ctx: StyleContext): { width: number; height: number } {
  if (ctx.deviceAspect === undefined) throw new Error('device-frame 레이어를 그리려면 기기 비율(deviceAspect)이 필요합니다')
  const height = layer.h * ctx.scale.y
  return { width: height * ctx.deviceAspect, height }
}

export function layerStyle(layer: Layer, ctx: StyleContext): Style {
  const { x: sx, y: sy } = ctx.scale
  const s = Math.min(sx, sy)
  switch (layer.type) {
    case 'rect':
      return {
        position: 'absolute',
        left: (layer.x ?? 0) * sx,
        top: (layer.y ?? 0) * sy,
        width: layer.w === undefined ? ctx.out.w - (layer.x ?? 0) * sx : layer.w * sx,
        height: layer.h === undefined ? ctx.out.h - (layer.y ?? 0) * sy : layer.h * sy,
        ...fillStyle(layer.fill, ctx.vars),
        borderRadius: (layer.radius ?? 0) * s,
        ...commonStyle(layer),
      }
    case 'image':
      return {
        position: 'absolute',
        left: (layer.x ?? 0) * sx,
        top: (layer.y ?? 0) * sy,
        width: layer.w === undefined ? ctx.out.w - (layer.x ?? 0) * sx : layer.w * sx,
        height: layer.h === undefined ? ctx.out.h - (layer.y ?? 0) * sy : layer.h * sy,
        objectFit: layer.fit ?? 'contain',
        borderRadius: (layer.radius ?? 0) * s,
        ...commonStyle(layer),
      }
    case 'text': {
      const left = layer.x * sx
      const textColor = color(layer.color ?? '#000000', ctx.vars)
      return {
        position: 'absolute',
        display: 'block',
        left,
        top: layer.y * sy,
        width: layer.w === undefined ? ctx.out.w - left : layer.w * sx,
        fontFamily: ctx.fontFamilies(layer).join(', '),
        fontSize: layer.size * s,
        fontWeight: layer.weight ?? 400,
        ...(textColor === undefined ? {} : { color: textColor }),
        textAlign: layer.align ?? 'left',
        lineHeight: layer.lineHeight ?? 1.2,
        ...(layer.maxLines === undefined ? {} : { lineClamp: layer.maxLines }),
        ...commonStyle(layer),
      }
    }
    case 'device-frame': {
      // 프레임 바깥 상자는 기기 화면 비율을 따른다. 프레임 값(radius·bezel)은 화면 픽셀 단위라 같은 배율로 줄인다.
      const { width, height } = deviceBox(layer, ctx)
      const frame = ctx.deviceFrame
      const f = frame ? height / frame.height : 0
      return {
        position: 'absolute',
        display: 'flex',
        left: layer.x * sx,
        top: layer.y * sy,
        width,
        height,
        boxSizing: 'border-box',
        ...(frame
          ? {
              padding: frame.bezel * f,
              ...(isCssColor(frame.color) ? { backgroundColor: frame.color } : {}),
              borderRadius: frame.radius * f,
            }
          : {}),
        ...commonStyle(layer),
      }
    }
  }
}

/** device-frame 안의 화면(이미지 또는 자리표시) 스타일. */
export function deviceScreenStyle(layer: DeviceFrameLayer, ctx: StyleContext): Style {
  const { height } = deviceBox(layer, ctx)
  const frame = ctx.deviceFrame
  const radius = frame ? (Math.max(0, frame.radius - frame.bezel) * height) / frame.height : 0
  return { width: '100%', height: '100%', objectFit: 'cover', borderRadius: radius }
}
