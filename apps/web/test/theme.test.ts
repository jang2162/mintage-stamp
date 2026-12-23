import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const src = resolve(dirname(fileURLToPath(import.meta.url)), '../src')
const read = (file: string) => readFileSync(join(src, file), 'utf8')
const brand = read('brand.css')
/** ui 의 색(brand.css 의 --ui-*)과 앱이 더한 색(theme.css 의 --color-*). */
const tokens = new Map(
  [...`${brand}${read('theme.css')}`.matchAll(/--(?:ui|color)-([a-z-]+):\s*(#[0-9a-f]{6});/g)].map((m) => [m[1]!, m[2]!]),
)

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

test('the page is dark only, keeps the navy surface and uses the roomy size', () => {
  const html = readFileSync(join(src, '../index.html'), 'utf8')
  expect(html).toContain('data-ui-theme="dark"')
  expect(html).toContain('data-ui-density="comfortable"')
  expect(tokens.get('bg')).toBe('#0f172a')
  expect(tokens.get('accent')).toBe('#2cc7a8')
  // 색 파일은 --mode dark 로 만든다. 밝은 색 블록이 있으면 옵션을 빠뜨리고 다시 만든 것이다.
  expect(brand.match(/color-scheme: \w+/g)).toEqual(['color-scheme: dark'])
})

// ui 가 스스로 검사하는 짝(본문·흐린 글자·단추)은 빼고, 앱이 직접 그리는 자리의 짝만 본다.
test.each([
  ...['bg', 'sunken', 'card'].flatMap((s) => ['fg', 'muted', 'accent-text', 'danger-text', 'warn-text', 'success-text'].map((c) => [c, s])),
  ['fg', 'accent-soft'],
  ['accent-text', 'accent-soft'],
  ['on-accent', 'accent'],
])('text %s on %s is at least 4.5:1', (text, surface) => {
  expect(contrast(text, surface)).toBeGreaterThanOrEqual(4.5)
})

test.each([
  ['control', 'bg'],
  ['control', 'sunken'],
  ['focus', 'bg'],
  // 편집기의 선택 윤곽은 흰 템플릿 위에도 어두운 템플릿 위에도 그려진다.
  ['selection', '#ffffff'],
  ['selection', 'bg'],
])('edge %s on %s is at least 3:1', (edge, surface) => {
  expect(contrast(edge, surface)).toBeGreaterThanOrEqual(3)
})

test('app markup only names colors that exist', () => {
  // Tailwind 는 모르는 색 이름을 오류 없이 버린다. ui 로 옮기기 전의 이름이나 오타가 남으면 색만 조용히 빠진다.
  const own = ['brand', 'selection', 'guide', 'transparent', 'current']
  const known = new Set([...[...tokens.keys()].map((name) => `ui-${name}`), 'ui-hover', 'ui-press', ...own])
  const notColors = /^(left|right|center|sub|title|xs|dashed|solid|separate|[0-9trblxy].*)$|^(t|r|b|l|x|y)$/
  const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx'))
  const unknown = files.flatMap((f) =>
    [...read(f).matchAll(/[\s"'`:](?:text|bg|border|outline)-([a-z][a-z-]*)(?=[\s"'`])/g)]
      .map((m) => m[1]!)
      .filter((name) => !known.has(name) && !notColors.test(name))
      .map((name) => `${f}: ${name}`),
  )
  expect(unknown).toEqual([])
})

test('class names take colors from tokens', () => {
  const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx'))
  expect(files.length).toBeGreaterThan(20)
  const offenders = files.flatMap((f) =>
    [...readFileSync(join(src, f), 'utf8').matchAll(/-\[#[0-9a-fA-F]+\]/g)].map((m) => `${f}: ${m[0]}`),
  )
  expect(offenders).toEqual([])
})
