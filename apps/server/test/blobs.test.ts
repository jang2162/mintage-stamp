import { existsSync, mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sha256Hex } from '@mintage/core'
import { describe, expect, it } from 'vitest'
import { BlobStore } from '../src/blobs.ts'

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]))
}

describe('BlobStore', () => {
  it('blob put is idempotent and atomic', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mintage-blob-'))
    const store = new BlobStore(dir)
    const bytes = new Uint8Array([1, 2, 3, 4])
    const a = store.put(bytes)
    const b = store.put(bytes)
    expect(a).toBe(b)
    expect(a).toBe(sha256Hex(bytes))
    expect(store.has(a)).toBe(true)
    expect(store.has('0'.repeat(64))).toBe(false)
    expect(Array.from(store.get(a))).toEqual([1, 2, 3, 4])
    const files = walk(dir)
    expect(files.filter((f) => f.endsWith('.tmp'))).toEqual([])
    expect(files).toEqual([join(dir, 'sha256', a.slice(0, 2), a.slice(2, 4), a)])
    expect(existsSync(files[0]!)).toBe(true)
  })

  it('rejects malformed hashes', () => {
    const store = new BlobStore(mkdtempSync(join(tmpdir(), 'mintage-blob-')))
    expect(() => store.get('../etc/passwd')).toThrow()
    expect(store.has('zz')).toBe(false)
  })
})
