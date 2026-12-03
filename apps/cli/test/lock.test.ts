import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readLock, writeLock, type LockFile } from '../src/lock.ts'

let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'mintage-lock-'))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const entry = (n: string) => ({ outputId: `o-${n}`, hash: `h-${n}`, filesFingerprint: `f-${n}` })

describe('lock file', () => {
  it('returns null when missing', () => {
    expect(readLock(root)).toBeNull()
  })

  it('lock round-trip is stable', () => {
    const a: LockFile = {
      version: 1,
      server: 'http://s',
      project: 'p',
      files: { 'b.png': entry('b'), 'a.png': entry('a') },
    }
    const b: LockFile = {
      files: { 'a.png': entry('a'), 'b.png': entry('b') },
      project: 'p',
      server: 'http://s',
      version: 1,
    }
    writeLock(root, a)
    const first = readFileSync(join(root, 'mintage-lock.json'))
    writeLock(root, b)
    const second = readFileSync(join(root, 'mintage-lock.json'))
    expect(second.equals(first)).toBe(true)
    expect(first.toString().endsWith('}\n')).toBe(true)
    expect(Object.keys(JSON.parse(first.toString()).files)).toEqual(['a.png', 'b.png'])
    expect(readLock(root)).toEqual(b)
    expect(readdirSync(root)).toEqual(['mintage-lock.json'])
  })

  it('refuses a malformed lock', () => {
    writeFileSync(join(root, 'mintage-lock.json'), '{"version":2}')
    expect(() => readLock(root)).toThrow(/mintage-lock\.json/)
  })
})
