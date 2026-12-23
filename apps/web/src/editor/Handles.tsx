import type { PointerEvent as ReactPointerEvent } from 'react'

import { t } from '../strings.ts'
import type { Guide, Rect } from './snap.ts'

/** 손잡이 방향. dx·dy 는 -1(왼쪽·위), 0, 1(오른쪽·아래). */
export type Dir = { dx: -1 | 0 | 1; dy: -1 | 0 | 1 }

const DIRS: Record<string, Dir> = {
  nw: { dx: -1, dy: -1 },
  n: { dx: 0, dy: -1 },
  ne: { dx: 1, dy: -1 },
  e: { dx: 1, dy: 0 },
  se: { dx: 1, dy: 1 },
  s: { dx: 0, dy: 1 },
  sw: { dx: -1, dy: 1 },
  w: { dx: -1, dy: 0 },
}

/** 레이어 종류마다 쓸 수 있는 손잡이. 글자는 높이가 내용으로 정해져 너비만, 기기 프레임은 비율이 정해져 모서리만. */
export type HandleSet = 'all' | 'width' | 'corners'
const HANDLES: Record<HandleSet, string[]> = {
  all: ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'],
  width: ['e', 'w'],
  corners: ['nw', 'ne', 'se', 'sw'],
}

const MIN_SIZE = 1

const rad = (deg: number) => (deg * Math.PI) / 180

/**
 * 손잡이 하나를 delta(문서 단위)만큼 끌었을 때의 새 상자. 돌린 상자는 레이어 자기 축으로 늘리고
 * 맞은편 모서리·변이 제자리에 있도록 위치를 옮긴다. keepRatio 면 더 많이 바뀐 쪽의 배율을 두 축에 쓴다.
 */
export function resizeBox(start: Rect, rotate: number, dir: Dir, delta: { x: number; y: number }, keepRatio: boolean): Rect {
  const cos = Math.cos(rad(rotate))
  const sin = Math.sin(rad(rotate))
  // 화면 축의 움직임을 레이어 축으로.
  const lx = delta.x * cos + delta.y * sin
  const ly = -delta.x * sin + delta.y * cos
  let w = dir.dx ? Math.max(MIN_SIZE, start.w + dir.dx * lx) : start.w
  let h = dir.dy ? Math.max(MIN_SIZE, start.h + dir.dy * ly) : start.h
  if (keepRatio) {
    const sx = w / start.w
    const sy = h / start.h
    const s = dir.dx && dir.dy ? (Math.abs(sx - 1) >= Math.abs(sy - 1) ? sx : sy) : dir.dx ? sx : sy
    w = Math.max(MIN_SIZE, start.w * s)
    h = Math.max(MIN_SIZE, start.h * s)
  }
  // 맞은편이 고정되도록 가운데가 움직이는 양(레이어 축) → 화면 축.
  const mx = (dir.dx * (w - start.w)) / 2
  const my = (dir.dy * (h - start.h)) / 2
  const cx = start.x + start.w / 2 + mx * cos - my * sin
  const cy = start.y + start.h / 2 + mx * sin + my * cos
  return { x: cx - w / 2, y: cy - h / 2, w, h }
}

/** -180 이상 180 미만으로. */
export function normalizeAngle(deg: number): number {
  return (((deg % 360) + 540) % 360) - 180
}

/**
 * 가운데를 축으로 from → to 로 끈 만큼 돌린 각도(도, 시계 방향). snap 이면 15° 단위로 맞춘다.
 * 좌표는 같은 기준(화면 픽셀)이면 된다.
 */
export function rotateAngle(
  start: number,
  center: { x: number; y: number },
  from: { x: number; y: number },
  to: { x: number; y: number },
  snap: boolean,
): number {
  const a0 = Math.atan2(from.y - center.y, from.x - center.x)
  const a1 = Math.atan2(to.y - center.y, to.x - center.x)
  const deg = start + ((a1 - a0) * 180) / Math.PI
  const value = snap ? Math.round(deg / 15) * 15 : Math.round(deg * 10) / 10
  return normalizeAngle(value)
}

export type Selected = { index: number; box: Rect; rotate: number }

/**
 * 고른 레이어의 윤곽·손잡이·좌표 표시·맞춤 안내선. 좌표는 문서 단위이고 px 로 화면에 옮긴다.
 * 손잡이를 잡으면 onStart 로 알린다 — 끄는 동안의 계산은 캔버스가 한다.
 */
export function Handles(props: {
  selected: Selected[]
  px: { x: number; y: number }
  /** 손잡이를 보일지(하나만 골랐고, 잠기지 않았고, 고칠 수 있을 때). */
  editable: boolean
  handleSet: HandleSet
  guides: Guide[]
  frame: { w: number; h: number }
  onStart: (kind: { type: 'resize'; dir: Dir } | { type: 'rotate' }, e: ReactPointerEvent) => void
}) {
  const { selected, px, editable, handleSet, guides, frame, onStart } = props
  const single = selected.length === 1 ? selected[0]! : null
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0">
      {selected.map(({ index, box, rotate }) => (
        <div
          key={index}
          data-outline={index}
          className="absolute box-border outline-2 outline-selection outline-solid"
          style={{
            left: box.x * px.x,
            top: box.y * px.y,
            width: box.w * px.x,
            height: box.h * px.y,
            transform: rotate ? `rotate(${rotate}deg)` : undefined,
          }}
        >
          {editable && single && (
            <>
              {HANDLES[handleSet].map((name) => {
                const dir = DIRS[name]!
                return (
                  <span
                    key={name}
                    data-handle={name}
                    className="pointer-events-auto absolute box-border size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-[2px] border border-selection bg-ui-fg"
                    style={{ left: `${((dir.dx + 1) / 2) * 100}%`, top: `${((dir.dy + 1) / 2) * 100}%`, cursor: cursorFor(name, rotate) }}
                    onPointerDown={(e) => {
                      if (e.button !== 0) return
                      e.stopPropagation()
                      e.preventDefault()
                      onStart({ type: 'resize', dir }, e)
                    }}
                  />
                )
              })}
              <span className="absolute bottom-full left-1/2 h-5 w-px -translate-x-1/2 bg-selection" />
              <span
                data-handle="rotate"
                className="pointer-events-auto absolute bottom-full left-1/2 mb-5 size-3 -translate-x-1/2 translate-y-1/2 cursor-grab rounded-full border border-selection bg-ui-fg"
                onPointerDown={(e) => {
                  if (e.button !== 0) return
                  e.stopPropagation()
                  e.preventDefault()
                  onStart({ type: 'rotate' }, e)
                }}
              />
            </>
          )}
        </div>
      ))}
      {single && (
        <span
          className="absolute rounded-ui-sm bg-ui-accent px-1.5 py-px font-mono text-xs whitespace-nowrap text-ui-on-accent"
          style={{ left: single.box.x * px.x, top: (single.box.y + single.box.h) * px.y + 8 }}
        >
          {t('editor.coords', {
            x: Math.round(single.box.x),
            y: Math.round(single.box.y),
            w: Math.round(single.box.w),
            h: Math.round(single.box.h),
          })}
        </span>
      )}
      {guides.map((g) => (
        <span
          key={`${g.axis}${g.at}`}
          data-guide={g.axis}
          className="absolute bg-guide"
          style={
            g.axis === 'x'
              ? { left: g.at * px.x, top: 0, width: 1, height: frame.h }
              : { top: g.at * px.y, left: 0, height: 1, width: frame.w }
          }
        />
      ))}
    </div>
  )
}

const CURSORS = ['ns-resize', 'nesw-resize', 'ew-resize', 'nwse-resize']
const BASE_ANGLE: Record<string, number> = { n: 0, ne: 45, e: 90, se: 135, s: 180, sw: 225, w: 270, nw: 315 }

/** 돌린 상자에서도 손잡이가 끄는 방향을 가리키는 커서. */
function cursorFor(name: string, rotate: number): string {
  const angle = (((BASE_ANGLE[name]! + rotate) % 180) + 180) % 180
  return CURSORS[Math.round(angle / 45) % 4]!
}
