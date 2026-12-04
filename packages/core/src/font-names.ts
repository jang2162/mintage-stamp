// fontkit 없이 글꼴 이름만 해석한다. 웹(@mintage/core/light)과 렌더러가 같이 쓰고, 글리프 검사는 fonts.ts 의 FontSet 에 남는다.
import type { FontRef } from './template/schema.ts'

export class FontError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'FontError'
  }
}

export function resolveFontNames(font: FontRef, locale: string): string[] {
  if (typeof font === 'string') return [font]
  if (Array.isArray(font)) return [...font]
  const picked = font[locale] ?? font['*']
  if (picked === undefined) throw new FontError(`언어 ${locale} 에 쓸 글꼴이 없습니다`)
  return typeof picked === 'string' ? [picked] : [...picked]
}
