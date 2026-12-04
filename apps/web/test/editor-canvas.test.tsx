import {
  builtinPresets,
  layerStyle,
  type FontInfo,
  type Layer,
  type ProjectConfig,
  type SourceInfo,
  type TemplateDoc,
} from '@mintage/core/light'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { Canvas, aspectMismatch } from '../src/editor/Canvas.tsx'
import { useEditor, type Combo } from '../src/editor/state.ts'
import { fakeApi } from './fake-api.tsx'

afterEach(() => vi.unstubAllGlobals())

const CONFIG: ProjectConfig = {
  locales: ['ko', 'en'],
  defaultLocale: 'ko',
  profiles: {
    appstore: {
      preset: 'appstore',
      devices: ['iphone-6.9', 'ipad-13'],
      vars: { title: { ko: '안녕', en: 'Hello' }, ink: '#FF0000' },
      sources: { screen: 'home-shot' },
      shots: [{ id: 'home', template: 'project/frame' }],
    },
  },
}

// 출력(iPhone 1320×2868)의 절반 좌표계라 배율이 2 다.
const HALF: TemplateDoc = {
  size: [660, 1434],
  layers: [
    { type: 'rect', fill: '#0F172A', name: '배경' },
    { type: 'text', var: 'title', x: 40, y: 60, w: 400, font: 'Pretendard', size: 48, color: '{{ink}}' },
    { type: 'rect', x: 100, y: 500, w: 200, h: 100, fill: '{{missing}}', locked: true, name: '잠김' },
  ],
}

const HOME: Combo = { profile: 'appstore', shot: 'home', locale: 'ko', device: 'iphone-6.9' }

function Harness(props: { template: TemplateDoc; combo?: Combo; readOnly?: boolean }) {
  const editor = useEditor({
    project: 'demo',
    name: 'frame',
    init: { template: props.template, templateVersion: 1, config: CONFIG, configVersion: 1, combo: props.combo ?? HOME },
  })
  return (
    <>
      <input aria-label="메모" />
      <Canvas project="demo" editor={editor} registry={builtinPresets} readOnly={props.readOnly ?? false} />
      <pre data-testid="layers">{JSON.stringify(editor.state.template.layers)}</pre>
      <pre data-testid="selection">{JSON.stringify(editor.state.selection)}</pre>
    </>
  )
}

function setup(opts: { template?: TemplateDoc; combo?: Combo; readOnly?: boolean; fonts?: FontInfo[]; sources?: SourceInfo[] } = {}) {
  fakeApi({ 'GET /fonts': opts.fonts ?? [], 'GET /projects/demo/sources': opts.sources ?? [] })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const view = render(
    <QueryClientProvider client={client}>
      <Harness template={opts.template ?? HALF} combo={opts.combo} readOnly={opts.readOnly} />
    </QueryClientProvider>,
  )
  return view
}

const layers = () => JSON.parse(screen.getByTestId('layers').textContent!) as Layer[]
const layerEl = (i: number) => document.querySelector<HTMLElement>(`[data-layer="${i}"]`)!

function click(el: Element, init: { shiftKey?: boolean } = {}) {
  fireEvent.pointerDown(el, { button: 0, clientX: 10, clientY: 10, ...init })
  fireEvent.pointerUp(window, { button: 0, clientX: 10, clientY: 10 })
}

test('canvas positions layer from layerStyle', async () => {
  setup()
  await screen.findByRole('region', { name: '캔버스' })
  const ctx = {
    scale: { x: 2, y: 2 },
    out: { w: 1320, h: 2868 },
    vars: { title: '안녕', ink: '#FF0000' },
    fontFamilies: () => ['Pretendard'],
  }
  const text = layerEl(1)
  const expected = layerStyle(HALF.layers[1]!, ctx)
  expect(text.style.left).toBe(`${expected.left}px`)
  expect(text.style.top).toBe(`${expected.top}px`)
  expect(text.style.width).toBe(`${expected.width}px`)
  expect(text.style.fontSize).toBe(`${expected.fontSize}px`)
  expect(text.style.color).toBe('rgb(255, 0, 0)')
  expect(text.textContent).toBe('안녕')
  // w·h 를 생략한 사각형은 출력 끝까지 채운다.
  expect(layerEl(0).style.width).toBe('1320px')
  expect(layerEl(0).style.height).toBe('2868px')
  // 빠진 색 변수는 빈 값 — Satori 처럼 지정하지 않은 것으로 그린다.
  expect(layerEl(2).style.backgroundColor).toBe('')
})

test('arrow keys nudge selected layer', async () => {
  const user = userEvent.setup()
  setup()
  click(await waitFor(() => layerEl(1)))
  expect(screen.getByTestId('selection').textContent).toBe('[1]')
  await user.keyboard('{ArrowRight}{ArrowDown}{ArrowDown}')
  expect(layers()[1]).toMatchObject({ x: 41, y: 62 })
  expect(layerEl(1).style.left).toBe('82px')
})

test('shift arrow moves 10px', async () => {
  const user = userEvent.setup()
  setup()
  click(await waitFor(() => layerEl(1)))
  await user.keyboard('{Shift>}{ArrowLeft}{ArrowUp}{/Shift}')
  expect(layers()[1]).toMatchObject({ x: 30, y: 50 })
})

test('keys ignored while typing in a field', async () => {
  const user = userEvent.setup()
  setup()
  click(await waitFor(() => layerEl(1)))
  await user.click(screen.getByLabelText('메모'))
  await user.keyboard('{ArrowRight}{Delete}')
  expect(layers()).toHaveLength(3)
  expect(layers()[1]).toMatchObject({ x: 40, y: 60 })
})

test('locked layer cannot move', async () => {
  const user = userEvent.setup()
  setup()
  const locked = await waitFor(() => layerEl(2))
  click(locked)
  // 고를 수는 있다.
  expect(screen.getByTestId('selection').textContent).toBe('[2]')
  await user.keyboard('{ArrowRight}')
  fireEvent.pointerDown(locked, { button: 0, clientX: 10, clientY: 10 })
  fireEvent.pointerMove(window, { clientX: 200, clientY: 200 })
  fireEvent.pointerUp(window, { clientX: 200, clientY: 200 })
  expect(layers()[2]).toMatchObject({ x: 100, y: 500 })
  expect(document.querySelector('[data-handle="rotate"]')).toBeNull()
})

test('drag moves the layer once in history', async () => {
  setup()
  const text = await waitFor(() => layerEl(1))
  click(text)
  const frame = document.querySelector<HTMLElement>('[data-frame]')!
  // 화면 1px 이 문서 몇 단위인지는 맞춤 배율에 달렸다. 손잡이 상자의 너비로 거꾸로 구한다.
  const outline = document.querySelector<HTMLElement>('[data-outline]')!
  const perUnit = parseFloat(outline.style.width) / 400
  expect(frame).toBeTruthy()
  fireEvent.pointerDown(text, { button: 0, clientX: 50, clientY: 50 })
  fireEvent.pointerMove(window, { clientX: 50 + 13 * perUnit, clientY: 50 + 7 * perUnit })
  fireEvent.pointerMove(window, { clientX: 50 + 26 * perUnit, clientY: 50 + 14 * perUnit })
  fireEvent.pointerUp(window, { clientX: 50 + 26 * perUnit, clientY: 50 + 14 * perUnit })
  expect(layers()[1]).toMatchObject({ x: 66, y: 74 })
})

test('rotate snaps to 15 degrees with shift', async () => {
  setup()
  click(await waitFor(() => layerEl(1)))
  const outline = document.querySelector<HTMLElement>('[data-outline]')!
  const cx = parseFloat(outline.style.left) + parseFloat(outline.style.width) / 2
  const cy = parseFloat(outline.style.top) + parseFloat(outline.style.height) / 2
  const at = (deg: number) => ({ clientX: cx + 100 * Math.cos((deg * Math.PI) / 180), clientY: cy + 100 * Math.sin((deg * Math.PI) / 180) })

  const handle = document.querySelector('[data-handle="rotate"]')!
  // 위쪽(-90°)에서 잡아 40° 돌린다.
  fireEvent.pointerDown(handle, { button: 0, ...at(-90) })
  fireEvent.pointerMove(window, { ...at(-50), shiftKey: true })
  fireEvent.pointerUp(window, { ...at(-50), shiftKey: true })
  expect(layers()[1]!.rotate).toBe(45)
  expect(layerEl(1).style.transform).toBe('rotate(45deg)')

  fireEvent.pointerDown(document.querySelector('[data-handle="rotate"]')!, { button: 0, ...at(-90 + 45) })
  fireEvent.pointerMove(window, at(-90 + 45 + 22))
  fireEvent.pointerUp(window, at(-90 + 45 + 22))
  expect(layers()[1]!.rotate).toBeCloseTo(67, 0)
})

test('resize with shift keeps the ratio', async () => {
  const box: TemplateDoc = { size: [660, 1434], layers: [{ type: 'rect', x: 100, y: 500, w: 200, h: 100, fill: '#fff' }] }
  setup({ template: box })
  click(await waitFor(() => layerEl(0)))
  const perUnit = parseFloat(document.querySelector<HTMLElement>('[data-outline]')!.style.width) / 200
  const drag = (shiftKey: boolean) => {
    fireEvent.pointerDown(document.querySelector('[data-handle="se"]')!, { button: 0, clientX: 0, clientY: 0 })
    fireEvent.pointerMove(window, { clientX: 50 * perUnit, clientY: 10 * perUnit, shiftKey })
    fireEvent.pointerUp(window, { clientX: 50 * perUnit, clientY: 10 * perUnit, shiftKey })
  }
  drag(true)
  // 더 많이 바뀐 쪽(너비 ×1.25)을 따라 높이도 ×1.25. 왼쪽 위는 그대로다.
  expect(layers()[0]).toMatchObject({ x: 100, y: 500, w: 250, h: 125 })
  drag(false)
  expect(layers()[0]).toMatchObject({ x: 100, y: 500, w: 300, h: 135 })
})

test('aspect warning over 1 percent', async () => {
  expect(aspectMismatch({ w: 1320, h: 2868 }, { w: 1320, h: 2868 })).toBe(false)
  // 0.5% 차이는 늘어나도 눈에 띄지 않는다.
  expect(aspectMismatch({ w: 1320, h: 2868 }, { w: 1320, h: 2882 })).toBe(false)
  expect(aspectMismatch({ w: 2064, h: 2752 }, { w: 1320, h: 2868 })).toBe(true)

  setup({ template: { size: [1320, 2868], layers: [] } })
  await screen.findByRole('region', { name: '캔버스' })
  expect(screen.queryByText('이 기기에서는 비율이 달라 늘어나요')).toBeNull()
})

test('aspect warning shows for a device with another ratio', async () => {
  setup({ template: { size: [1320, 2868], layers: [] }, combo: { ...HOME, device: 'ipad-13' } })
  expect(await screen.findByText('이 기기에서는 비율이 달라 늘어나요')).toBeTruthy()
})

test('image layers use blob urls and a gray placeholder when the source is missing', async () => {
  const hash = 'b'.repeat(64)
  setup({
    template: {
      size: [1320, 2868],
      layers: [
        { type: 'image', slot: 'screen', x: 0, y: 0, w: 100, h: 100 },
        { type: 'image', slot: 'logo', x: 0, y: 200, w: 100, h: 100 },
        { type: 'image', asset: 'c'.repeat(64), x: 0, y: 400, w: 100, h: 100 },
      ],
    },
    sources: [{ slot: 'home-shot', locale: '*', hash, version: 1, contentType: 'image/png', updatedAt: '2026-12-01T00:00:00Z' }],
  })
  await waitFor(() => expect(layerEl(0).getAttribute('src')).toBe(`/api/v1/projects/demo/blobs/${hash}`))
  expect(layerEl(1).tagName).toBe('DIV')
  expect(layerEl(1).style.backgroundColor).toBe('rgb(71, 85, 105)')
  expect(layerEl(2).getAttribute('src')).toBe(`/api/v1/projects/demo/blobs/${'c'.repeat(64)}`)
})

test('canvas registers only the fonts its text layers use', async () => {
  const families: string[] = []
  vi.stubGlobal(
    'FontFace',
    class {
      load = vi.fn(async () => this)
      constructor(family: string) {
        families.push(family)
      }
    },
  )
  Object.defineProperty(document, 'fonts', { value: { add: vi.fn(), delete: vi.fn() }, configurable: true })
  const f = (name: string, hash: string): FontInfo => ({ name, weight: 400, style: 'normal', hash, builtin: false })
  setup({ fonts: [f('Pretendard', '1'.repeat(64)), f('Other', '2'.repeat(64))] })
  await waitFor(() => expect(families).toEqual(['Pretendard']))
})

test('delete, undo, redo and duplicate from the keyboard', async () => {
  const user = userEvent.setup()
  setup()
  click(await waitFor(() => layerEl(1)))
  await user.keyboard('{Control>}d{/Control}')
  expect(layers()).toHaveLength(4)
  expect(screen.getByTestId('selection').textContent).toBe('[3]')
  await user.keyboard('{Delete}')
  expect(layers()).toHaveLength(3)
  await user.keyboard('{Meta>}z{/Meta}')
  expect(layers()).toHaveLength(4)
  await user.keyboard('{Meta>}{Shift>}z{/Shift}{/Meta}')
  expect(layers()).toHaveLength(3)
})

test('read-only canvas selects but does not edit', async () => {
  const user = userEvent.setup()
  setup({ readOnly: true })
  click(await waitFor(() => layerEl(1)))
  expect(screen.getByTestId('selection').textContent).toBe('[1]')
  await user.keyboard('{ArrowRight}{Delete}')
  expect(layers()).toHaveLength(3)
  expect(layers()[1]).toMatchObject({ x: 40 })
  expect(document.querySelector('[data-handle]')).toBeNull()
})

test('shift click adds to the selection and empty canvas clears it', async () => {
  setup()
  click(await waitFor(() => layerEl(1)))
  click(layerEl(2), { shiftKey: true })
  expect(screen.getByTestId('selection').textContent).toBe('[1,2]')
  click(document.querySelector('[data-frame]')!)
  expect(screen.getByTestId('selection').textContent).toBe('[]')
})
