import { snap } from '../src/editor/snap.ts'

const canvas = { w: 1000, h: 2000 }

test('snap to canvas center', () => {
  // 가운데가 498 → 캔버스 가운데 500 으로 붙는다.
  const r = snap({ x: 398, y: 50, w: 200, h: 100 }, [], canvas)
  expect(r.x).toBe(400)
  expect(r.y).toBeUndefined()
  expect(r.guides).toContainEqual({ axis: 'x', at: 500 })
})

test('snap to canvas edges and other layers', () => {
  expect(snap({ x: 3, y: 1897, w: 100, h: 100 }, [], canvas)).toEqual({
    x: 0,
    y: 1900,
    guides: [
      { axis: 'x', at: 0 },
      { axis: 'y', at: 2000 },
    ],
  })
  // 다른 레이어의 오른쪽 끝(300)에 왼쪽 끝이 붙는다.
  const r = snap({ x: 304, y: 700, w: 50, h: 50 }, [{ x: 100, y: 100, w: 200, h: 80 }], canvas)
  expect(r.x).toBe(300)
  expect(r.guides).toContainEqual({ axis: 'x', at: 300 })
})

test('snap leaves far rects alone and honours the threshold', () => {
  expect(snap({ x: 120, y: 333, w: 50, h: 50 }, [], canvas)).toEqual({ guides: [] })
  expect(snap({ x: 20, y: 333, w: 50, h: 50 }, [], canvas, 30).x).toBe(0)
})
