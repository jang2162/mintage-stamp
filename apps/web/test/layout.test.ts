import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const webSrc = resolve(dirname(fileURLToPath(import.meta.url)), '../src')

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? sourceFiles(join(dir, e.name)) : e.name.endsWith('.tsx') ? [join(dir, e.name)] : [],
  )
}

test('horizontal scroll boxes are positioned', () => {
  // 표 안의 sr-only(position: absolute)는 가장 가까운 위치 지정 조상을 기준으로 놓인다. 스크롤 상자가 static 이면
  // 그 요소가 상자에 잘리지 않고 문서 폭을 늘려 360px 화면이 가로로 밀린다.
  const offenders = sourceFiles(webSrc).flatMap((file) =>
    [...readFileSync(file, 'utf8').matchAll(/className="([^"]*\boverflow-x-auto\b[^"]*)"/g)]
      .filter((m) => !/\b(relative|absolute|fixed|sticky)\b/.test(m[1]))
      .map((m) => `${file.slice(webSrc.length + 1)}: ${m[1]}`),
  )
  expect(offenders).toEqual([])
})
