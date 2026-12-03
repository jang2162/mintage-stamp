import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CliError } from '../src/errors.ts'
import { hashFile, removeFileOnly, resolveInside, writeFileAtomic } from '../src/fsafe.ts'

let root: string
let outside: string

beforeEach(() => {
  const base = mkdtempSync(join(tmpdir(), 'mintage-fsafe-'))
  root = join(base, 'root')
  outside = join(base, 'outside')
  mkdirSync(root)
  mkdirSync(outside)
})
afterEach(() => {
  rmSync(join(root, '..'), { recursive: true, force: true })
})

describe('resolveInside', () => {
  it('refuses unsafe paths', () => {
    symlinkSync(outside, join(root, 'link'))
    for (const rel of ['', '.', './', '../x', 'a/../../x', '/etc/x', 'a\\b', 'C:x', 'link/x.png', 'a/..']) {
      expect(() => resolveInside(root, rel), JSON.stringify(rel)).toThrow(CliError)
    }
  })

  it('reports code 1 with the offending path', () => {
    try {
      resolveInside(root, '../x')
    } catch (e) {
      expect(e).toBeInstanceOf(CliError)
      expect((e as CliError).code).toBe(1)
      expect((e as CliError).message).toBe('unsafe path: ../x')
      return
    }
    throw new Error('did not throw')
  })

  it('accepts nested relative paths, including not-yet-existing ones', () => {
    expect(resolveInside(root, 'a/b.png')).toBe(join(root, 'a', 'b.png'))
    expect(resolveInside(root, 'a/../b.png')).toBe(join(root, 'b.png'))
  })
})

describe('writeFileAtomic', () => {
  it('atomic write leaves no temp on success', () => {
    const abs = join(root, 'd', 'f.bin')
    writeFileAtomic(abs, new Uint8Array([1, 2, 3]))
    writeFileAtomic(abs, new Uint8Array([4, 5]))
    expect([...readFileSync(abs)]).toEqual([4, 5])
    expect(readdirSync(join(root, 'd'))).toEqual(['f.bin'])
  })

  it('write over directory refused', () => {
    mkdirSync(join(root, 'dir'))
    expect(() => writeFileAtomic(join(root, 'dir'), new Uint8Array([1]))).toThrow(CliError)
    expect(readdirSync(root)).toEqual(['dir'])
  })
})

describe('removeFileOnly', () => {
  it('never removes directories', () => {
    mkdirSync(join(root, 'dir'))
    writeFileSync(join(root, 'dir', 'keep'), 'x')
    expect(() => removeFileOnly(join(root, 'dir'))).toThrow(CliError)
    expect(existsSync(join(root, 'dir', 'keep'))).toBe(true)
  })

  it('removes a file and tolerates a missing one', () => {
    writeFileSync(join(root, 'f'), 'x')
    removeFileOnly(join(root, 'f'))
    expect(existsSync(join(root, 'f'))).toBe(false)
    expect(() => removeFileOnly(join(root, 'f'))).not.toThrow()
  })
})

describe('hashFile', () => {
  it('returns sha256 hex, or null when missing', () => {
    writeFileSync(join(root, 'f'), 'abc')
    expect(hashFile(join(root, 'f'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
    expect(hashFile(join(root, 'nope'))).toBeNull()
  })
})
