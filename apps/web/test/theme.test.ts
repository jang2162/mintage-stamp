import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const src = resolve(dirname(fileURLToPath(import.meta.url)), '../src')
const css = readFileSync(join(src, 'theme.css'), 'utf8')
const tokens = new Map([...css.matchAll(/--color-([a-z-]+):\s*(#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]]))

function luminance(name: string): number {
  const hex = name.startsWith('#') ? name : tokens.get(name)
  if (!hex) throw new Error(`no color token: ${name}`)
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi! + 0.05) / (lo! + 0.05)
}

const SURFACES = ['bg', 'panel', 'sunken', 'code']

test.each([
  ...SURFACES.flatMap((s) => ['fg', 'soft', 'muted', 'link', 'link-hover', 'ok', 'wait', 'danger'].map((c) => [c, s])),
  // 채운 단추 위의 글자: 보통·올림·누름.
  ['bg', 'accent'],
  ['bg', 'accent-hover'],
  ['bg', 'accent-press'],
  // 고른 항목과 상태 배지.
  ...['fg', 'soft', 'muted', 'link'].map((c) => [c, 'accent-soft']),
  ['ok', 'ok-bg'],
  ['wait', 'wait-bg'],
  ['wait', 'notice-bg'],
  ['link', 'notice-bg'],
  ['danger', 'danger-bg'],
  ['soft', 'divider'],
])('text %s on %s is at least 4.5:1', (text, surface) => {
  expect(contrast(text, surface)).toBeGreaterThanOrEqual(4.5)
})

test.each([
  // 초점 표시·단추와 입력 테두리·고른 항목의 테두리.
  ...['bg', 'panel', 'sunken'].flatMap((s) => ['accent', 'accent-line', 'line-strong', 'danger-line'].map((c) => [c, s])),
  // 편집기의 선택 윤곽은 흰 템플릿 위에도 그려진다.
  ['accent-line', '#ffffff'],
])('edge %s on %s is at least 3:1', (edge, surface) => {
  expect(contrast(edge, surface)).toBeGreaterThanOrEqual(3)
})

test('class names take colors from tokens', () => {
  const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx'))
  expect(files.length).toBeGreaterThan(20)
  const offenders = files.flatMap((f) =>
    [...readFileSync(join(src, f), 'utf8').matchAll(/-\[#[0-9a-fA-F]+\]/g)].map((m) => `${f}: ${m[0]}`),
  )
  expect(offenders).toEqual([])
})
