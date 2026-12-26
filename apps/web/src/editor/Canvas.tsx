import { Button, IconButton, SystemIcon, ToggleButton } from '@develma/ui'
import {
  deviceScreenStyle,
  layerStyle,
  pickSourceLocale,
  resolveFontNames,
  sourceRef,
  type FontInfo,
  type Layer,
  type Preset,
  type PresetRegistry,
  type ProjectConfig,
  type SourceInfo,
  type Style,
  type StyleContext,
  type TemplateDoc,
} from '@mintage/core/light'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'

import { apiUrl, requestList } from '../api.ts'
import { queryKeys, seg } from '../queries.ts'
import { t } from '../strings.ts'
import { ensureFonts } from './fonts.ts'
import { Handles, resizeBox, rotateAngle, type Dir, type HandleSet, type Selected } from './Handles.tsx'
import { snap, SNAP_THRESHOLD, type Guide, type Rect } from './snap.ts'
import { comboVars } from './combo.ts'
import { deleteLayers, duplicateLayers, moved } from './layers.ts'
import type { Combo, Editor } from './state.ts'

export type Size = { w: number; h: number }

type DeviceSpec = NonNullable<Preset['devices']>[string]

/** 렌더러가 빠진 원본 자리를 칠하는 색(render/template.ts 의 PLACEHOLDER_COLOR). */
const PLACEHOLDER_COLOR = '#475569'
/** 기기를 고르지 않은 조합에서 기기 프레임을 그릴 비율(첫 내장 기기 iPhone 6.9"). 렌더러는 이때 그리지 않고 오류를 낸다. */
const FALLBACK_DEVICE_ASPECT = 1320 / 2868
/** 화면이 잴 수 없을 때(처음 그리기·jsdom) 맞춤 배율을 구할 칸 크기. */
const FALLBACK_VIEWPORT: Size = { w: 480, h: 560 }
const ZOOM_MIN = 0.05
const ZOOM_MAX = 8
const ZOOM_STEP = 1.25
/** 화살표 한 번의 이동(문서 단위). Shift 는 10배. */
const NUDGE = 1

/** 출력과 템플릿의 가로세로 비율이 1% 넘게 다른가 — 렌더러는 이때 템플릿을 출력에 늘려 맞춘다. */
export function aspectMismatch(out: Size, doc: Size): boolean {
  return Math.abs(out.w / out.h / (doc.w / doc.h) - 1) > 0.01
}

/** 조합이 그리는 출력 크기와 기기. 전개(expand)와 같은 규칙: 기기가 있으면 기기 크기, custom 은 프로필 size, 아니면 프리셋 첫 출력. */
export function comboOutput(
  config: ProjectConfig,
  registry: PresetRegistry,
  combo: Combo,
  template: TemplateDoc,
): { out: Size | null; device?: DeviceSpec } {
  const profile = config.profiles[combo.profile]
  const preset = profile && registry.get(profile.preset)
  if (profile && preset) {
    const device = combo.device !== undefined ? preset.devices?.[combo.device] : undefined
    if (device) return { out: { w: device.width, h: device.height }, device }
    if (preset.id === 'custom' && profile.size) return { out: { w: profile.size[0], h: profile.size[1] } }
    const first = preset.outputs[0]
    if (first) return { out: { w: first.width, h: first.height } }
  }
  // 고를 조합이 없으면(아무도 안 쓰고 템플릿 종류 프로필도 없음) 템플릿 자기 크기로 본다.
  return { out: template.size ? { w: template.size[0], h: template.size[1] } : null }
}

/** 템플릿 자리 → 원본 해시. 매핑과 언어 고르기는 전개와 같은 core 규칙(sourceRef·pickSourceLocale)이다. */
function slotHash(config: ProjectConfig, combo: Combo, sources: SourceInfo[], slot: string): string | undefined {
  const profile = config.profiles[combo.profile]
  const shot = profile?.shots?.find((s) => s.id === combo.shot)
  const ref = sourceRef(slot, { ...profile?.sources, ...shot?.sources })
  const entry: Record<string, string> = {}
  for (const s of sources) if (s.slot === ref) entry[s.locale] = s.hash
  const locale = pickSourceLocale(entry, combo.locale, config.defaultLocale)
  return locale === undefined ? undefined : entry[locale]
}

function fontNames(layer: Layer, locale: string): string[] {
  if (layer.type !== 'text') return []
  try {
    return resolveFontNames(layer.font, locale)
  } catch {
    // 그 언어의 글꼴이 없다 — 렌더러는 거절한다. 캔버스는 기본 글꼴로 그리고 미리보기가 이유를 보인다.
    return []
  }
}

/**
 * layerStyle 의 값을 React 스타일로. 하나만 바꾼다: 브라우저의 줄 수 제한은 -webkit-box 로만 되므로
 * lineClamp 를 그 조합으로 푼다(Satori 는 lineClamp 를 그대로 받는다). 빈 문자열(빠진 색 변수)은 React 가
 * 지정하지 않은 것으로 다뤄 Satori 와 같다.
 */
function css(style: Style): CSSProperties {
  const { lineClamp, ...rest } = style
  if (lineClamp === undefined) return rest as CSSProperties
  return { ...rest, display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: lineClamp, overflow: 'hidden' } as CSSProperties
}

const num = (v: string | number | undefined): number => (typeof v === 'number' ? v : 0)

const blobUrl = (project: string, hash: string) => apiUrl(`/projects/${seg(project)}/blobs/${hash}`)

type Gesture =
  | { type: 'move'; ids: number[] }
  | { type: 'resize'; index: number; dir: Dir; box: Rect }
  | { type: 'rotate'; index: number; center: { x: number; y: number } }

type Active = { gesture: Gesture; start: { x: number; y: number }; layers: Layer[]; moved: boolean }

/** 레이어 상자를 바꾼 새 레이어. 종류마다 쓰는 필드만 고치고 값은 정수로 둔다. */
function withBox(layer: Layer, box: Rect): Layer {
  const x = Math.round(box.x)
  const y = Math.round(box.y)
  switch (layer.type) {
    case 'rect':
    case 'image':
      return { ...layer, x, y, w: Math.round(box.w), h: Math.round(box.h) }
    case 'text':
      return { ...layer, x, y, w: Math.round(box.w) }
    case 'device-frame':
      return { ...layer, x, y, h: Math.round(box.h) }
  }
}

const handleSetOf = (layer: Layer): HandleSet => (layer.type === 'text' ? 'width' : layer.type === 'device-frame' ? 'corners' : 'all')

const union = (rects: Rect[]): Rect => {
  const x = Math.min(...rects.map((r) => r.x))
  const y = Math.min(...rects.map((r) => r.y))
  return {
    x,
    y,
    w: Math.max(...rects.map((r) => r.x + r.w)) - x,
    h: Math.max(...rects.map((r) => r.y + r.h)) - y,
  }
}

/** 입력란·대화상자 안에서 누른 키는 편집기가 가로채지 않는다. */
function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="alertdialog"]') !== null
  )
}

/**
 * 편집 캔버스. 출력 크기의 무대에 레이어마다 layerStyle 을 그대로 그린 뒤 무대 전체를 확대 배율로 줄인다 —
 * 줄바꿈이 출력 픽셀 크기에서 정해져야 렌더러(Satori)와 같기 때문이다. 고른 조합의 문구·원본·기기로 그린다.
 */
export function Canvas(props: {
  project: string
  editor: Editor
  registry: PresetRegistry
  readOnly: boolean
  /** 캔버스에 끌어 놓은 파일과 놓은 자리(문서 단위). 편집기가 자산으로 올리고 레이어를 만든다. */
  onDropFile?: (file: File, at: { x: number; y: number }) => void
  /** 좁은 화면에서 미리보기 탭을 보는 동안 숨긴다. 넓은 화면에서는 늘 보인다. */
  narrowHidden?: boolean
}) {
  const { project, editor, registry, readOnly, onDropFile } = props
  const { state } = editor
  const { template, config, combo, selection } = state

  const fonts = useQuery({ queryKey: queryKeys.fonts, queryFn: () => requestList<FontInfo>('/fonts') })
  const sources = useQuery({
    queryKey: queryKeys.sources(project),
    queryFn: () => requestList<SourceInfo>(`/projects/${seg(project)}/sources`),
  })

  const { out, device } = comboOutput(config, registry, combo, template)
  const doc: Size | null = template.size ? { w: template.size[0], h: template.size[1] } : out
  const vars = useMemo(() => comboVars(config, combo), [config, combo])

  // 끄는 동안의 레이어. 놓을 때 한 번만 편집 기록에 넣는다.
  const [draft, setDraftState] = useState<Layer[] | null>(null)
  const draftRef = useRef<Layer[] | null>(null)
  const setDraft = (next: Layer[] | null) => {
    draftRef.current = next
    setDraftState(next)
  }
  const [guides, setGuides] = useState<Guide[]>([])
  const layers = draft ?? template.layers

  // 글자 상자의 높이는 내용으로 정해져 그린 뒤에 잰다(출력 픽셀).
  const elements = useRef(new Map<number, HTMLElement>())
  const [heights, setHeights] = useState<Record<number, number>>({})
  const [fontsLoaded, setFontsLoaded] = useState(0)
  const [fontsFailed, setFontsFailed] = useState<string[]>([])

  const usedFonts = useMemo(() => {
    const names = new Set(template.layers.flatMap((l) => fontNames(l, combo.locale)))
    return (fonts.data ?? []).filter((f) => names.has(f.name))
  }, [fonts.data, template.layers, combo.locale])
  useEffect(() => {
    if (usedFonts.length === 0) {
      setFontsFailed([])
      return
    }
    let live = true
    ensureFonts(usedFonts).then(
      (failed) => {
        if (!live) return
        setFontsFailed(failed)
        setFontsLoaded((n) => n + 1)
      },
      // 등록 자체가 던졌다(FontFace 를 못 만듦 등). 받지 못한 것과 같게 경고만 띄운다.
      () => live && setFontsFailed(usedFonts.map((f) => f.name)),
    )
    return () => {
      live = false
    }
  }, [usedFonts])

  // 확대: 'fit' 은 칸에 맞춤, 숫자는 문서 1단위가 화면 몇 px 인지(1 = 100%).
  const [zoom, setZoom] = useState<'fit' | number>('fit')
  const scroller = useRef<HTMLDivElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const [viewport, setViewport] = useState<Size>(FALLBACK_VIEWPORT)
  useEffect(() => {
    const el = scroller.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => {
      // 안쪽 여백(p-7 = 28px × 2)을 뺀 칸.
      if (el.clientWidth > 0 && el.clientHeight > 0) setViewport({ w: el.clientWidth - 56, h: el.clientHeight - 56 })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const scale = out && doc ? { x: out.w / doc.w, y: out.h / doc.h } : { x: 1, y: 1 }
  const fitView = out ? Math.max(ZOOM_MIN / scale.x, Math.min(viewport.w / out.w, viewport.h / out.h)) : 1
  // view: 출력 1px 이 화면 몇 px 인가. px: 문서 1단위가 화면 몇 px 인가.
  const view = zoom === 'fit' ? fitView : zoom / scale.x
  const px = { x: view * scale.x, y: view * scale.y }
  const zoomValue = px.x

  // 휠(트랙패드 핀치는 Ctrl+휠로 온다)에 Ctrl·Cmd 를 누르면 확대. React 의 onWheel 은 passive 라 막을 수 없어 직접 붙인다.
  const zoomRef = useRef(zoomValue)
  zoomRef.current = zoomValue
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      // 마우스 휠은 한 칸이 deltaY 100 안팎이라 그대로 쓰면 2.7배씩 뛴다. 단추 한 번만큼으로 묶는다. 핀치는 값이 작아 그대로다.
      const factor = Math.min(ZOOM_STEP, Math.max(1 / ZOOM_STEP, Math.exp(-e.deltaY * 0.01)))
      setZoom(clampZoom(zoomRef.current * factor))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  const ctx: StyleContext | null =
    out && doc
      ? {
          scale,
          out,
          vars,
          deviceAspect: device ? device.width / device.height : FALLBACK_DEVICE_ASPECT,
          ...(device ? { deviceFrame: { height: device.height, ...device.frame } } : {}),
          fontFamilies: (layer) => fontNames(layer, combo.locale),
        }
      : null

  /** 레이어의 상자(문서 단위, 돌리기 전). 그린 스타일에서 거꾸로 구한다 — 생략한 w·h·기기 비율도 그린 그대로다. */
  function boxOf(layer: Layer, index: number): Rect {
    if (!ctx) return { x: 0, y: 0, w: 0, h: 0 }
    const st = layerStyle(layer, ctx)
    const height =
      typeof st.height === 'number'
        ? st.height
        : (heights[index] ?? (layer.type === 'text' ? layer.size * (layer.lineHeight ?? 1.2) * Math.min(scale.x, scale.y) : 0))
    return { x: num(st.left) / scale.x, y: num(st.top) / scale.y, w: num(st.width) / scale.x, h: height / scale.y }
  }

  useLayoutEffect(() => {
    const next: Record<number, number> = {}
    layers.forEach((l, i) => {
      const el = elements.current.get(i)
      if (l.type === 'text' && el && el.offsetHeight > 0) next[i] = el.offsetHeight
    })
    setHeights((prev) => (sameRecord(prev, next) ? prev : next))
  }, [layers, vars, fontsLoaded, combo.locale, out?.w, out?.h])

  // 끄기 — 창에 붙여 손잡이 밖으로 나가도 따라간다.
  const active = useRef<Active | null>(null)
  const live = useRef({ px, boxOf, doc, editor })
  live.current = { px, boxOf, doc, editor }

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const a = active.current
      if (!a) return
      const { px, boxOf, doc } = live.current
      const delta = { x: (e.clientX - a.start.x) / px.x, y: (e.clientY - a.start.y) / px.y }
      if (!a.moved && Math.hypot(e.clientX - a.start.x, e.clientY - a.start.y) < 1) return
      a.moved = true
      const g = a.gesture
      if (g.type === 'move') {
        const boxes = g.ids.map((i) => boxOf(a.layers[i]!, i))
        const group = union(boxes)
        const others = a.layers.flatMap((l, i) => (g.ids.includes(i) ? [] : [boxOf(l, i)]))
        const target = { ...group, x: group.x + delta.x, y: group.y + delta.y }
        const hit = doc ? snap(target, others, doc, SNAP_THRESHOLD / px.x) : { guides: [] }
        const dx = (hit.x ?? target.x) - group.x
        const dy = (hit.y ?? target.y) - group.y
        setGuides(hit.guides)
        setDraft(a.layers.map((l, i) => (g.ids.includes(i) ? moved(l, dx, dy) : l)))
      } else if (g.type === 'resize') {
        const layer = a.layers[g.index]!
        const keep = e.shiftKey || layer.type === 'device-frame'
        const box = resizeBox(g.box, layer.rotate ?? 0, g.dir, delta, keep)
        setDraft(a.layers.map((l, i) => (i === g.index ? withBox(l, box) : l)))
      } else {
        const layer = a.layers[g.index]!
        const rect = frameRef.current?.getBoundingClientRect()
        const origin = { x: rect?.left ?? 0, y: rect?.top ?? 0 }
        const rotate = rotateAngle(
          layer.rotate ?? 0,
          g.center,
          { x: a.start.x - origin.x, y: a.start.y - origin.y },
          { x: e.clientX - origin.x, y: e.clientY - origin.y },
          e.shiftKey,
        )
        setDraft(a.layers.map((l, i) => (i === g.index ? { ...l, rotate } : l)))
      }
    }
    const onUp = () => {
      const a = active.current
      if (!a) return
      active.current = null
      setGuides([])
      const d = draftRef.current
      setDraft(null)
      if (d && a.moved) commit(live.current.editor, a.layers, d, a.gesture.type)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
  }, [])

  function select(next: number[]) {
    editor.apply((s) => ({ ...s, selection: next }), t('editor.layers'))
  }

  function begin(gesture: Gesture, e: ReactPointerEvent) {
    active.current = { gesture, start: { x: e.clientX, y: e.clientY }, layers: template.layers, moved: false }
  }

  /** 문서 좌표의 점 아래에서 i 보다 뒤에 있는 잠기지 않은 레이어 중 맨 앞. 돌린 레이어는 점을 거꾸로 돌려 잰다. */
  function unlockedBelow(i: number, e: ReactPointerEvent): number | null {
    const rect = frameRef.current?.getBoundingClientRect()
    const p = { x: (e.clientX - (rect?.left ?? 0)) / px.x, y: (e.clientY - (rect?.top ?? 0)) / px.y }
    for (let j = i - 1; j >= 0; j--) {
      const layer = template.layers[j]!
      if (layer.locked) continue
      const box = boxOf(layer, j)
      const c = { x: box.x + box.w / 2, y: box.y + box.h / 2 }
      const a = (-(layer.rotate ?? 0) * Math.PI) / 180
      const dx = p.x - c.x
      const dy = p.y - c.y
      const x = c.x + dx * Math.cos(a) - dy * Math.sin(a)
      const y = c.y + dx * Math.sin(a) + dy * Math.cos(a)
      if (x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h) return j
    }
    return null
  }

  function onLayerDown(hit: number, e: ReactPointerEvent) {
    if (e.button !== 0) return
    // 잠긴 레이어는 캔버스에서 고르지 않는다. 그 아래 잠기지 않은 레이어로 넘기고, 없으면 빈 곳을 누른 것과 같다.
    // 잠긴 레이어는 레이어 목록에서 고른다.
    const i = template.layers[hit]?.locked ? unlockedBelow(hit, e) : hit
    if (i === null) return
    e.stopPropagation()
    if (e.shiftKey) return select(selection.includes(i) ? selection.filter((x) => x !== i) : [...selection, i])
    const next = selection.includes(i) ? selection : [i]
    if (next !== selection) select(next)
    if (readOnly) return
    const ids = next.filter((x) => template.layers[x] && !template.layers[x].locked)
    if (ids.length > 0) begin({ type: 'move', ids }, e)
  }

  // 키보드: 화살표 이동, Delete, 되돌리기·다시 하기·복제. 입력란에 포커스가 있으면 가로채지 않는다.
  const keyState = useRef({ editor, readOnly, selection, layers: template.layers })
  keyState.current = { editor, readOnly, selection, layers: template.layers }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTyping(e.target)) return
      const { editor, readOnly, selection, layers } = keyState.current
      const key = e.key.toLowerCase()
      const mod = e.metaKey || e.ctrlKey
      if (mod && key === 'z') {
        e.preventDefault()
        if (readOnly) return
        if (e.shiftKey) editor.redo()
        else editor.undo()
        return
      }
      const picked = selection.filter((i) => layers[i] !== undefined)
      if (mod && key === 'd') {
        // 브라우저의 북마크 단축키보다 먼저 막는다.
        e.preventDefault()
        if (readOnly || picked.length === 0) return
        editor.apply((s) => duplicateLayers(s, picked), t('editor.duplicate'))
        return
      }
      if (mod || e.altKey || readOnly || picked.length === 0) return
      if (key === 'delete' || key === 'backspace') {
        e.preventDefault()
        editor.apply((s) => deleteLayers(s, picked), t('editor.deleteLabel'))
        return
      }
      const arrows: Record<string, [number, number]> = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }
      const dir = arrows[key]
      if (!dir) return
      e.preventDefault()
      const step = e.shiftKey ? NUDGE * 10 : NUDGE
      const ids = picked.filter((i) => !layers[i]!.locked)
      if (ids.length === 0) return
      editor.apply(
        (s) => ({
          ...s,
          template: {
            ...s.template,
            layers: s.template.layers.map((l, i) => (ids.includes(i) ? moved(l, dir[0] * step, dir[1] * step) : l)),
          },
        }),
        t('editor.move'),
      )
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const picked = selection.filter((i) => layers[i] !== undefined)
  const selected: Selected[] = ctx ? picked.map((i) => ({ index: i, box: boxOf(layers[i]!, i), rotate: layers[i]!.rotate ?? 0 })) : []
  const single = picked.length === 1 ? layers[picked[0]!]! : null
  const mismatch = out && doc ? aspectMismatch(out, doc) : false

  function zoomBy(factor: number) {
    setZoom(clampZoom(zoomValue * factor))
  }

  return (
    <section
      aria-label={t('editor.canvas')}
      className={`flex min-w-0 flex-[999_1_400px] flex-col bg-ui-bg bg-[radial-gradient(var(--ui-border)_1px,transparent_1px)] bg-size-[20px_20px] editor-mid:col-start-2 editor-mid:row-span-2 editor-mid:row-start-1 ${props.narrowHidden ? 'max-md:hidden' : ''}`}
      onDragOver={(e) => {
        if (!readOnly && onDropFile && e.dataTransfer.types.includes('Files')) e.preventDefault()
      }}
      onDrop={(e) => {
        const file = e.dataTransfer.files[0]
        if (readOnly || !onDropFile || !file) return
        e.preventDefault()
        const rect = frameRef.current?.getBoundingClientRect()
        const at = rect
          ? { x: Math.round((e.clientX - rect.left) / px.x), y: Math.round((e.clientY - rect.top) / px.y) }
          : { x: Math.round((doc?.w ?? 0) / 2), y: Math.round((doc?.h ?? 0) / 2) }
        onDropFile(file, at)
      }}
    >
      <div className="editor-mid:sticky editor-mid:top-0">
        <div className="flex flex-wrap items-center gap-2 border-b border-ui-border bg-ui-bg px-3 py-2 text-sub">
          <div role="group" aria-label={t('editor.zoom')} className="flex flex-wrap items-center gap-1.5">
            <ToggleButton size="sm" isSelected={zoom === 'fit'} onChange={() => setZoom('fit')}>
              {t('editor.zoomFit')}
            </ToggleButton>
            <Button size="sm" color="neutral" onClick={() => setZoom(1)}>
              {t('editor.zoomActual')}
            </Button>
            <IconButton size="sm" label={t('editor.zoomOut')} icon={<SystemIcon name="minus" />} onClick={() => zoomBy(1 / ZOOM_STEP)} />
            <span className="min-w-[48px] text-center font-mono text-ui-muted">{Math.round(zoomValue * 100)}%</span>
            <IconButton size="sm" label={t('editor.zoomIn')} icon={<SystemIcon name="plus" />} onClick={() => zoomBy(ZOOM_STEP)} />
          </div>
          {mismatch && <span className="text-ui-warn-text">{t(device ? 'editor.aspectDevice' : 'editor.aspectOutput')}</span>}
          {fontsFailed.length > 0 && (
            <span className="text-ui-warn-text">{t('editor.fontsFailed', { fonts: fontsFailed.join(', ') })}</span>
          )}
        </div>
        <div ref={scroller} className="relative h-[70vh] min-h-[480px] overflow-auto">
          <div
            className="flex min-h-full min-w-full items-center justify-center p-7"
            style={{ width: 'max-content' }}
            onPointerDown={(e) => {
              if (e.button === 0 && !e.shiftKey && selection.length > 0) select([])
            }}
          >
            {out && ctx ? (
              <div
                ref={frameRef}
                data-frame
                className="relative shrink-0 shadow-[0_0_0_1px_var(--ui-border)] select-none"
                style={{ width: out.w * view, height: out.h * view }}
              >
                <div
                  className="absolute top-0 left-0 overflow-hidden"
                  style={{ width: out.w, height: out.h, transform: `scale(${view})`, transformOrigin: '0 0' }}
                >
                  {layers.map((layer, i) => (
                    <LayerView
                      key={i}
                      index={i}
                      layer={layer}
                      ctx={ctx}
                      text={layer.type === 'text' ? (vars[layer.var] ?? '') : ''}
                      src={imageUrl(layer)}
                      elementRef={(el) => {
                        if (el) elements.current.set(i, el)
                        else elements.current.delete(i)
                      }}
                      onPointerDown={(e) => onLayerDown(i, e)}
                    />
                  ))}
                </div>
                <Handles
                  selected={selected}
                  px={px}
                  editable={!readOnly && single !== null && !single.locked}
                  handleSet={single ? handleSetOf(single) : 'all'}
                  guides={guides}
                  frame={{ w: out.w * view, h: out.h * view }}
                  onStart={(kind, e) => {
                    const index = picked[0]!
                    const box = boxOf(template.layers[index]!, index)
                    if (kind.type === 'resize') begin({ type: 'resize', index, dir: kind.dir, box }, e)
                    else begin({ type: 'rotate', index, center: { x: (box.x + box.w / 2) * px.x, y: (box.y + box.h / 2) * px.y } }, e)
                  }}
                />
              </div>
            ) : (
              <p className="m-0 text-sub text-ui-muted">{t('templates.sizeUnknown')}</p>
            )}
          </div>
        </div>
      </div>
    </section>
  )

  function imageUrl(layer: Layer): string | undefined {
    if (layer.type === 'image' && layer.asset !== undefined) return blobUrl(project, layer.asset)
    if (layer.type !== 'image' && layer.type !== 'device-frame') return undefined
    const hash = slotHash(config, combo, sources.data ?? [], layer.slot!)
    return hash === undefined ? undefined : blobUrl(project, hash)
  }
}

const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z))

function sameRecord(a: Record<number, number>, b: Record<number, number>): boolean {
  const ka = Object.keys(a)
  return ka.length === Object.keys(b).length && ka.every((k) => a[Number(k)] === b[Number(k)])
}

function commit(editor: Editor, before: Layer[], after: Layer[], type: Gesture['type']) {
  const changed = new Set(after.flatMap((l, i) => (l !== before[i] && JSON.stringify(l) !== JSON.stringify(before[i]) ? [i] : [])))
  if (changed.size === 0) return
  const label = t(type === 'move' ? 'editor.move' : type === 'resize' ? 'editor.resize' : 'editor.rotate')
  editor.apply(
    (s) => ({ ...s, template: { ...s.template, layers: s.template.layers.map((l, i) => (changed.has(i) ? after[i]! : l)) } }),
    label,
  )
}

/** 레이어 하나. 렌더러의 layerNode 와 같은 모양(사각형 div, 그림 img 또는 회색 자리표시, 글자 div, 프레임 안 화면). */
function LayerView(props: {
  index: number
  layer: Layer
  ctx: StyleContext
  text: string
  src: string | undefined
  elementRef: (el: HTMLElement | null) => void
  onPointerDown: (e: ReactPointerEvent) => void
}) {
  const { index, layer, ctx, text, src, elementRef, onPointerDown } = props
  const style = css(layerStyle(layer, ctx))
  const common = { 'data-layer': index, ref: elementRef, onPointerDown, draggable: false }
  switch (layer.type) {
    case 'rect':
      return <div {...common} style={style} />
    case 'image':
      return src !== undefined ? (
        <img {...common} alt="" src={src} style={imgStyle(style)} />
      ) : (
        <div {...common} style={placeholder(style)} />
      )
    case 'text':
      return (
        <div {...common} style={style}>
          {text}
        </div>
      )
    case 'device-frame': {
      const screen = css(deviceScreenStyle(layer, ctx))
      return (
        <div {...common} style={style}>
          {src !== undefined ? <img alt="" src={src} style={imgStyle(screen)} draggable={false} /> : <div style={placeholder(screen)} />}
        </div>
      )
    }
  }
}

/** Tailwind 기본 스타일의 img { max-width: 100% } 가 출력보다 큰 그림을 줄이지 않게 푼다(Satori 에는 없는 규칙). */
const imgStyle = (style: CSSProperties): CSSProperties => ({ ...style, maxWidth: 'none' })

/** 빠진 원본: 같은 상자를 회색으로(렌더러의 미리보기 자리표시와 같다). */
function placeholder(style: CSSProperties): CSSProperties {
  const { objectFit: _, ...box } = style
  return { ...box, backgroundColor: PLACEHOLDER_COLOR }
}
