import type { OutputInfo } from './api.ts'
import type { OutputKey } from './output-key.ts'
import { repoPathProblem } from './repo-config.ts'

/** 그 프로필의 산출물들이 각 축으로 값이 둘 이상인지. profileAxes 로 센다. */
export type OutputAxes = { locale: boolean; device: boolean; shot: boolean }

/**
 * 한 프로필의 산출물들에서 축마다 값이 둘 이상인지 센다. CLI 의 init(제안)과 pull(경로 풀이)이 같은 기준을 쓴다.
 * 생성 전·실패한 행도 넘긴다 — 원본이 일부 언어만 있어도 받을 경로는 모든 언어를 담아야 한다.
 */
export function profileAxes(outputs: { key: OutputKey }[]): OutputAxes {
  const many = (pick: (key: OutputKey) => string | null) => new Set(outputs.map((o) => pick(o.key))).size > 1
  return { locale: many((k) => k.locale), device: many((k) => k.device), shot: many((k) => k.shot) }
}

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
  if (out.bundle && !isDir) return { error: `this profile produces several files, so its path must end with /: ${pattern}` }
  for (const [axis, token] of AXIS_TOKENS) {
    if (axes[axis] && !pattern.includes(token))
      return { error: `the profile has several ${axis} values, so its path needs ${token}: ${pattern}` }
  }
  // 파일 이름은 서버가 준 값이다. 디렉터리 밖으로 나가는 이름은 받지 않는다.
  if (file.name === '' || file.name === '.' || file.name === '..' || /[/\\]/.test(file.name)) {
    return { error: `invalid file name from the server: ${file.name}` }
  }

  const values: Record<string, string | null> = {
    '{locale}': out.localeDir,
    '{device}': out.key.device,
    '{shot}': out.key.shot,
    '{name}': stem(file.name),
  }
  const empty = Object.keys(values).find((token) => values[token] === null && pattern.includes(token))
  if (empty) return { error: `this output has no value for ${empty}: ${pattern}` }
  // 한 번에 바꾼다. 차례로 바꾸면 넣은 값 안의 {name} 같은 글자가 다시 바뀐다.
  let path = pattern.replace(/\{(?:locale|device|shot|name)\}/g, (token) => values[token]!)
  if (isDir) path += file.name

  const problem = repoPathProblem(path)
  if (problem) return { error: `resolved path is not a relative path inside the repository (${problem}): ${path}` }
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
  if (info.format === null) throw new Error(`template output has no format: ${profile}`)
  if (!locale && !device && !shot) return `assets/${profile}.${info.format}`
  const dir = locale ? `assets/${profile}/{locale}/` : `assets/${profile}/`
  const file = `${device ? '{device}-' : ''}${shot ? '{shot}' : '{name}'}`
  return `${dir}${file}.${info.format}`
}

/** 프로필별로 산출물을 묶는다. 순서는 서버가 준 차례다. */
export function groupOutputsByProfile(outputs: OutputInfo[]): Map<string, OutputInfo[]> {
  const groups = new Map<string, OutputInfo[]>()
  for (const o of outputs) {
    const list = groups.get(o.key.profile) ?? []
    list.push(o)
    groups.set(o.key.profile, list)
  }
  return groups
}

/**
 * 서버 산출물로 프로필마다 받을 경로를 제안한다. CLI init 과 웹의 「레포 연결」이 같은 결과를 내야 해서 여기 둔다.
 * 전개에 성공한 산출물(지문이 있음)이 하나도 없는 프로필은 원본이 없어 아직 만들 수 없는 것이라 결과에 넣지 않는다.
 * 축은 실패한 행까지 포함해 센다 — 원본이 일부 언어만 있어도 받을 경로는 모든 언어를 담아야 한다.
 */
export function suggestOutputs(outputs: OutputInfo[]): Record<string, string> {
  const result: Record<string, string> = {}
  const groups = groupOutputsByProfile(outputs)
  for (const profile of [...groups.keys()].sort()) {
    const rows = groups.get(profile)!
    if (!rows.some((o) => o.fingerprint !== '')) continue
    result[profile] = suggestOutputPath(profile, {
      bundle: rows.some((o) => o.bundle),
      format: rows.find((o) => o.format !== null)?.format ?? null,
      axes: profileAxes(rows),
    })
  }
  return result
}
