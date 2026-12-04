/** 문서 좌표의 상자. 회전은 보지 않는다 — 맞춤은 돌리기 전 상자로 한다. */
export type Rect = { x: number; y: number; w: number; h: number }

/** 맞춘 선. axis 'x' 는 x = at 인 세로선, 'y' 는 y = at 인 가로선이다(문서 좌표). */
export type Guide = { axis: 'x' | 'y'; at: number }

/** 문서 단위의 기본 맞춤 거리. 캔버스는 화면 픽셀 기준으로 바꿔 넘긴다. */
export const SNAP_THRESHOLD = 6

type Hit = { pos: number; at: number; distance: number }

/** 한 축에서 상자의 앞·가운데·끝 중 기준선에 가장 가까운 것. 없으면 null. */
function nearest(start: number, size: number, lines: number[], threshold: number): Hit | null {
  let best: Hit | null = null
  for (const offset of [0, size / 2, size]) {
    for (const at of lines) {
      const distance = Math.abs(start + offset - at)
      if (distance <= threshold && (!best || distance < best.distance)) best = { pos: at - offset, at, distance }
    }
  }
  return best
}

/**
 * 캔버스 가장자리·가운데와 다른 레이어의 가장자리·가운데에 붙인다.
 * 붙은 축만 새 x·y 를 돌려주고, 붙지 않은 축은 비운다.
 */
export function snap(
  rect: Rect,
  others: Rect[],
  canvas: { w: number; h: number },
  threshold = SNAP_THRESHOLD,
): { x?: number; y?: number; guides: Guide[] } {
  const xs = [0, canvas.w / 2, canvas.w, ...others.flatMap((o) => [o.x, o.x + o.w / 2, o.x + o.w])]
  const ys = [0, canvas.h / 2, canvas.h, ...others.flatMap((o) => [o.y, o.y + o.h / 2, o.y + o.h])]
  const hx = nearest(rect.x, rect.w, xs, threshold)
  const hy = nearest(rect.y, rect.h, ys, threshold)
  const result: { x?: number; y?: number; guides: Guide[] } = { guides: [] }
  if (hx) {
    result.x = hx.pos
    result.guides.push({ axis: 'x', at: hx.at })
  }
  if (hy) {
    result.y = hy.pos
    result.guides.push({ axis: 'y', at: hy.at })
  }
  return result
}
