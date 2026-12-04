import { createHash } from 'node:crypto'

/** 렌더 결과를 바꾸는 코어 변경마다 올린다. */
export const RENDERER_VERSION = '2'

export function sha256Hex(data: Uint8Array | string): string {
  return createHash('sha256').update(data).digest('hex')
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize)
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const key of Object.keys(value).sort()) {
      const v = (value as Record<string, unknown>)[key]
      if (v !== undefined) out[key] = canonicalize(v)
    }
    return out
  }
  return value
}

/** 객체 키를 재귀로 정렬하고 undefined 값 키는 뺀다. 배열 순서는 유지한다. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalize(value))
}

export type FingerprintInput = {
  /** "<slot>@<locale|*>" → 원본 해시 */
  sources: Record<string, string>
  /** 템플릿 문서의 canonicalJson 해시 */
  template: string | null
  preset: { id: string; version: number }
  settings: unknown
  renderer: string
  /** 폰트 해시 목록 */
  fonts: string[]
}

export function fingerprint(input: FingerprintInput): string {
  return sha256Hex(canonicalJson({ ...input, fonts: [...input.fonts].sort() }))
}
