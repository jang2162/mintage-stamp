// 설정 문서를 고치는 순수 함수. 문서는 서버가 준 JSON 그대로(unknown)이고, 폼은 아는 필드만 바꾼다.
// 모르는 필드(새 서버가 더한 것, JSON 보기에서 손으로 넣은 것)를 잃지 않으려고 타입을 좁히지 않고 펼쳐서 복사한다.

type Obj = Record<string, unknown>

export function isObject(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function asObject(v: unknown): Obj {
  return isObject(v) ? v : {}
}

/** 문서의 profiles. 모양이 어긋났으면 빈 객체다. */
export function profilesOf(doc: unknown): Obj {
  return asObject(asObject(doc).profiles)
}

function withProfiles(doc: unknown, profiles: Obj): Obj {
  return { ...asObject(doc), profiles }
}

/**
 * 그 프로필에 patch 의 필드만 덮는다. 값이 undefined 인 필드는 지운다. 프로필이 없으면 만든다.
 * 문서·프로필의 나머지 필드는 그대로 두고, 원본은 바꾸지 않는다.
 */
export function applyProfileEdit(doc: unknown, name: string, patch: Record<string, unknown>): unknown {
  const profiles = profilesOf(doc)
  const profile: Obj = { ...asObject(profiles[name]) }
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) delete profile[key]
    else profile[key] = value
  }
  return withProfiles(doc, { ...profiles, [name]: profile })
}

/** 이름만 바꾼다. 목록 순서(JSON 의 키 순서)는 그 자리에 둔다. */
export function renameProfile(doc: unknown, from: string, to: string): unknown {
  const entries = Object.entries(profilesOf(doc)).map(([k, v]): [string, unknown] => [k === from ? to : k, v])
  return withProfiles(doc, Object.fromEntries(entries))
}

export function removeProfile(doc: unknown, name: string): unknown {
  const { [name]: _removed, ...rest } = profilesOf(doc)
  return withProfiles(doc, rest)
}

export function setLocales(doc: unknown, locales: string[], defaultLocale: string): unknown {
  return { ...asObject(doc), locales, defaultLocale }
}

/** 언어별 값(`"값"` 또는 `{ ko: "값", … }`)에서 한 언어의 값. locale 이 null 이면 언어 없는 값. */
export function localizedValue(value: unknown, locale: string | null): string {
  if (typeof value === 'string') return value
  if (locale !== null && isObject(value) && typeof value[locale] === 'string') return value[locale]
  return ''
}

/**
 * 언어별 값의 한 칸을 바꾼다. 문자열 하나로 두던 값을 언어 칸에서 고치면 다른 언어들도 그 문자열을 그대로 갖는
 * 맵으로 바꾼다 — 한 칸을 고쳤다고 나머지 언어의 값이 사라지면 안 된다. 빈 칸은 지우고, 모두 비면 undefined.
 */
export function setLocalizedValue(value: unknown, locale: string | null, text: string, locales: string[]): unknown {
  if (locale === null) return text === '' ? undefined : text
  const map: Obj = isObject(value) ? { ...value } : typeof value === 'string' ? Object.fromEntries(locales.map((l) => [l, value])) : {}
  if (text === '') delete map[locale]
  else map[locale] = text
  return Object.keys(map).length === 0 ? undefined : map
}

/** 저장된 판과 견준 변경 줄: `+ 프로필`, `- 프로필`, `~ 프로필`, `~ locales` 류. */
export function changeLines(base: unknown, doc: unknown): string[] {
  const lines: string[] = []
  const a = asObject(base)
  const b = asObject(doc)
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (key === 'profiles') continue
    if (JSON.stringify(a[key]) !== JSON.stringify(b[key])) lines.push(`~ ${key}`)
  }
  const pa = profilesOf(base)
  const pb = profilesOf(doc)
  for (const name of Object.keys(pb)) {
    if (!(name in pa)) lines.push(`+ ${name}`)
    else if (JSON.stringify(pa[name]) !== JSON.stringify(pb[name])) lines.push(`~ ${name}`)
  }
  for (const name of Object.keys(pa)) if (!(name in pb)) lines.push(`- ${name}`)
  return lines
}
