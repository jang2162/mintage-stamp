export type ConfigDiff = { added: string[]; removed: string[]; changed: string[]; other: string[] }

/** 객체 키 순서는 보지 않고, undefined 값의 키는 없는 것으로 본다. 배열은 순서까지 같아야 한다. */
function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => deepEqual(v, b[i]))
  }
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  const ra = a as Record<string, unknown>
  const rb = b as Record<string, unknown>
  const keys = new Set([...Object.keys(ra), ...Object.keys(rb)])
  for (const k of keys) if (!deepEqual(ra[k], rb[k])) return false
  return true
}

function record(v: unknown): Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
}

/**
 * 서버의 현재 설정(before)과 저장할 설정(after)을 JSON 값으로 비교한다. 서버는 받은 문서를 그대로 돌려주므로
 * 기본값을 채워 비교하지 않는다 — 채우려면 템플릿 이름까지 알아야 해서 검증은 서버에 맡긴다.
 * 프로필은 이름별로 추가·삭제·변경, 그 밖의 최상위 필드는 other 에 이름만 담는다.
 */
export function diffConfig(before: unknown, after: unknown): ConfigDiff {
  const prev = record(before)
  const next = record(after)
  const prevProfiles = record(prev.profiles)
  const nextProfiles = record(next.profiles)
  const diff: ConfigDiff = { added: [], removed: [], changed: [], other: [] }
  for (const name of Object.keys(nextProfiles)) {
    if (!Object.hasOwn(prevProfiles, name)) diff.added.push(name)
    else if (!deepEqual(prevProfiles[name], nextProfiles[name])) diff.changed.push(name)
  }
  for (const name of Object.keys(prevProfiles)) if (!Object.hasOwn(nextProfiles, name)) diff.removed.push(name)
  for (const key of new Set([...Object.keys(prev), ...Object.keys(next)])) {
    if (key !== 'profiles' && !deepEqual(prev[key], next[key])) diff.other.push(key)
  }
  diff.added.sort()
  diff.removed.sort()
  diff.changed.sort()
  diff.other.sort()
  return diff
}

export function diffLines(diff: ConfigDiff): string[] {
  return [
    ...diff.added.map((n) => `+ profile ${n}`),
    ...diff.removed.map((n) => `- profile ${n}`),
    ...diff.changed.map((n) => `~ profile ${n}`),
    ...diff.other.map((k) => `~ ${k}`),
  ]
}
