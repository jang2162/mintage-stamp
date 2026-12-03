import { builtinPresets, parseManifest, type Manifest } from '@mintage/core/light'

export type ManifestDiff = { added: string[]; removed: string[]; changed: string[]; other: string[] }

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

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/** 서버의 매니페스트도 같은 파서를 거친다. 지금의 규칙으로 읽히지 않으면 받은 그대로 비교한다. */
function normalize(before: unknown): Record<string, unknown> {
  try {
    return parseManifest(before, builtinPresets) as unknown as Record<string, unknown>
  } catch {
    return isRecord(before) ? before : {}
  }
}

/**
 * 서버에 있는 매니페스트(before, 없으면 null)와 올릴 매니페스트를 파싱한 값으로 비교한다.
 * 프로필은 이름별로 추가·삭제·변경, 그 밖의 최상위 필드는 other 에 이름만 담는다.
 */
export function diffManifest(before: unknown | null, after: Manifest): ManifestDiff {
  const afterProfiles = after.profiles
  if (before === null) return { added: Object.keys(afterProfiles).sort(), removed: [], changed: [], other: [] }

  const prev = normalize(before)
  const prevProfiles = isRecord(prev.profiles) ? prev.profiles : {}
  const next = after as unknown as Record<string, unknown>
  const diff: ManifestDiff = { added: [], removed: [], changed: [], other: [] }
  for (const name of Object.keys(afterProfiles)) {
    if (!Object.hasOwn(prevProfiles, name)) diff.added.push(name)
    else if (!deepEqual(prevProfiles[name], afterProfiles[name])) diff.changed.push(name)
  }
  for (const name of Object.keys(prevProfiles)) if (!Object.hasOwn(afterProfiles, name)) diff.removed.push(name)
  for (const key of new Set([...Object.keys(prev), ...Object.keys(next)])) {
    if (key !== 'profiles' && !deepEqual(prev[key], next[key])) diff.other.push(key)
  }
  diff.added.sort()
  diff.removed.sort()
  diff.changed.sort()
  diff.other.sort()
  return diff
}
