import type { OutputKey } from './output-key.ts'
import { repoPathProblem } from './repo-config.ts'

/** 그 프로필의 산출물들이 각 축으로 값이 둘 이상인지. CLI 는 같은 프로필의 OutputInfo.key 들에서 센다. */
export type OutputAxes = { locale: boolean; device: boolean; shot: boolean }

const AXIS_TOKENS = [
  ['locale', '{locale}'],
  ['device', '{device}'],
  ['shot', '{shot}'],
] as const

const stem = (name: string) => name.replace(/\.[^.]+$/, '')

/**
 * mintage.json outputs 의 값 하나와 서버가 준 파일 하나로 레포 기준 경로를 푼다.
 * 값이 / 로 끝나면 디렉터리(<값><파일 이름>), 아니면 틀이다. 자리표시자는 두 꼴 모두에서 채운다.
 * 축에 값이 둘 이상인데 그 자리표시자가 없으면 여러 파일이 한 경로를 덮어쓰므로 오류다.
 * 풀린 경로를 받는 쪽은 여전히 resolveInside 로 레포 안인지 확인한다 — 여기의 검사는 서버 값이 섞인 결과에 대한 첫 방어선일 뿐이다.
 */
export function resolveOutputPath(
  pattern: string,
  file: { name: string },
  out: { key: OutputKey; bundle: boolean; localeDir: string | null },
  axes: OutputAxes,
): { path: string } | { error: string } {
  const isDir = pattern.endsWith('/')
  // 묶음은 파일이 여럿이라 틀 하나로는 모두 다른 경로를 만들 수 없다.
  if (out.bundle && !isDir) return { error: `여러 파일을 받는 프로필이라 경로가 / 로 끝나야 합니다: ${pattern}` }
  for (const [axis, token] of AXIS_TOKENS) {
    if (axes[axis] && !pattern.includes(token)) return { error: `${axis} 값이 여럿이라 경로에 ${token} 이 있어야 합니다: ${pattern}` }
  }
  // 파일 이름은 서버가 준 값이다. 디렉터리 밖으로 나가는 이름은 받지 않는다.
  if (file.name === '' || file.name === '.' || file.name === '..' || /[/\\]/.test(file.name)) {
    return { error: `파일 이름이 올바르지 않습니다: ${file.name}` }
  }

  const values: Record<string, string | null> = {
    '{locale}': out.localeDir,
    '{device}': out.key.device,
    '{shot}': out.key.shot,
    '{name}': stem(file.name),
  }
  const empty = Object.keys(values).find((token) => values[token] === null && pattern.includes(token))
  if (empty) return { error: `이 산출물에는 ${empty} 에 넣을 값이 없습니다: ${pattern}` }
  // 한 번에 바꾼다. 차례로 바꾸면 넣은 값 안의 {name} 같은 글자가 다시 바뀐다.
  let path = pattern.replace(/\{(?:locale|device|shot|name)\}/g, (token) => values[token]!)
  if (isDir) path += file.name

  const problem = repoPathProblem(path)
  if (problem) return { error: `풀린 경로가 레포 안의 상대 경로가 아닙니다(${problem}): ${path}` }
  return { path }
}

/**
 * init 과 웹의 「레포 연결」이 함께 내는 제안 경로. 결과는 resolveOutputPath 로 오류 없이 풀려야 한다(테스트가 지킨다).
 * format 은 OutputInfo.format 이다 — 묶음이면 쓰지 않는다.
 */
export function suggestOutputPath(profile: string, info: { bundle: boolean; format: string | null; axes: OutputAxes }): string {
  const { locale, device, shot } = info.axes
  // 묶음은 디렉터리에만 받으므로 값이 여럿인 축마다 디렉터리 한 단을 둔다(R47).
  if (info.bundle) return `assets/${profile}/${locale ? '{locale}/' : ''}${device ? '{device}/' : ''}${shot ? '{shot}/' : ''}`
  if (info.format === null) throw new Error(`템플릿 산출물인데 형식이 없습니다: ${profile}`)
  if (!locale && !device && !shot) return `assets/${profile}.${info.format}`
  const dir = locale ? `assets/${profile}/{locale}/` : `assets/${profile}/`
  const file = `${device ? '{device}-' : ''}${shot ? '{shot}' : '{name}'}`
  return `${dir}${file}.${info.format}`
}
