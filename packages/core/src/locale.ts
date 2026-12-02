export type Localized<T> = T | Record<string, T>

export const LOCALE_PATTERN = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/

export function isLocaleCode(v: string): boolean {
  return LOCALE_PATTERN.test(v)
}

// 변수 값은 문자열뿐이라 객체면 언어 맵이다. 키가 하나라도 언어 코드 꼴이 아니면 맵으로 보지 않는다.
export function isLocalizedMap(v: unknown): v is Record<string, unknown> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false
  return Object.keys(v).every(isLocaleCode)
}
