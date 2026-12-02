import { describe, expect, it } from 'vitest'
import { canonicalJson, fingerprint, sha256Hex, type FingerprintInput } from '../src/hash.ts'

const base = (): FingerprintInput => ({
  sources: { 'logo@*': 'aaa', 'icon@ko': 'bbb' },
  template: 'tpl',
  preset: { id: 'og-basic', version: 1 },
  settings: { a: 1, b: { c: 2, d: 3 } },
  renderer: '1',
  fonts: ['f1', 'f2'],
})

describe('hash', () => {
  it('sha256Hex 는 소문자 hex 64자를 돌려준다', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })

  it('canonicalJson 은 키를 정렬하고 undefined 키를 뺀다', () => {
    expect(canonicalJson({ b: 1, a: { d: [2, 1], c: undefined } })).toBe('{"a":{"d":[2,1]},"b":1}')
  })

  it('fingerprint ignores key order', () => {
    const a = base()
    const b = { ...base(), settings: { b: { d: 3, c: 2 }, a: 1 } }
    const c = { ...base(), fonts: ['f2', 'f1'] }
    expect(fingerprint(a)).toBe(fingerprint(b))
    expect(fingerprint(a)).toBe(fingerprint(c))
  })

  it('fingerprint changes with any source hash', () => {
    const a = base()
    const b = { ...base(), sources: { 'logo@*': 'aaa', 'icon@ko': 'ccc' } }
    expect(fingerprint(a)).not.toBe(fingerprint(b))
  })
})
