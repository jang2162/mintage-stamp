import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const webSrc = resolve(dirname(fileURLToPath(import.meta.url)), '../src')
const coreLight = resolve(webSrc, '../../../packages/core/src/light.ts')

const ANY_IMPORT = /^\s*(?:import|export)\s+(?:[^'"]*?\sfrom\s+)?['"]([^'"]+)['"]/gm
// `import type`·`export type` 은 빌드에서 지워져 번들에 들어가지 않는다.
const RUNTIME_IMPORT = /^\s*(?:import|export)\s+(?!type\b)(?:[^'"]*?\sfrom\s+)?['"]([^'"]+)['"]/gm
const DYNAMIC_IMPORT = /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? sourceFiles(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : [],
  )
}

function specifiers(file: string, pattern: RegExp): string[] {
  const text = readFileSync(file, 'utf8')
  return [...text.matchAll(pattern), ...text.matchAll(DYNAMIC_IMPORT)].map((m) => m[1])
}

/** 시작 파일들에서 런타임 import 를 따라가며(상대 경로와 @mintage/core/light) 닿는 바깥 패키지 이름을 모은다. */
function runtimePackages(start: string[]): Set<string> {
  const packages = new Set<string>()
  const seen = new Set<string>()
  const queue = [...start]
  while (queue.length > 0) {
    const file = queue.pop()!
    if (seen.has(file)) continue
    seen.add(file)
    for (const spec of specifiers(file, RUNTIME_IMPORT)) {
      if (spec.startsWith('.')) {
        const target = resolve(dirname(file), spec)
        if (/\.tsx?$/.test(target) && existsSync(target)) queue.push(target)
      } else {
        packages.add(spec)
        if (spec === '@mintage/core/light') queue.push(coreLight)
      }
    }
  }
  return packages
}

const HEAVY = /^(sharp|satori|@resvg\/|fontkit|@realfavicongenerator\/|pretendard)/

test('web bundle imports only core/light', () => {
  const webFiles = sourceFiles(webSrc)
  // 타입만 가져오더라도 다른 진입점이면 다음 사람이 값을 가져오는 순간 무거운 쪽이 딸려 온다.
  const core = new Set(webFiles.flatMap((f) => specifiers(f, ANY_IMPORT)).filter((s) => s.startsWith('@mintage/')))
  expect([...core]).toEqual(['@mintage/core/light'])

  // web 이 아직 light 의 값을 가져오지 않아도 light 자체의 런타임 그래프를 함께 본다.
  const reached = runtimePackages([...webFiles, coreLight])
  expect([...reached].filter((p) => HEAVY.test(p))).toEqual([])
  expect(reached.has('react')).toBe(true)
})

test('the bundle check catches a heavy import', () => {
  const index = resolve(coreLight, '../index.ts')
  expect([...runtimePackages([index])].filter((p) => HEAVY.test(p)).length).toBeGreaterThan(0)
})

test('build never inlines assets as data: urls', async () => {
  // 서버 CSP 의 font-src 는 'self' 만이다. Vite 기본값은 4KB 미만 글꼴을 data: 로 CSS 에 넣어 브라우저가 막는다.
  const { default: config } = await import('../vite.config.ts')
  expect((config as { build?: { assetsInlineLimit?: number } }).build?.assetsInlineLimit).toBe(0)
})
