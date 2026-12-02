import { mkdirSync, readFileSync, renameSync, existsSync, writeFileSync, unlinkSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { sha256Hex } from '@mintage/core'

const HASH = /^[0-9a-f]{64}$/

export class BlobStore {
  readonly #dir: string

  constructor(dir: string) {
    this.#dir = dir
  }

  #path(hash: string): string {
    if (!HASH.test(hash)) throw new Error(`잘못된 blob 해시: ${hash}`)
    return join(this.#dir, 'sha256', hash.slice(0, 2), hash.slice(2, 4), hash)
  }

  put(bytes: Uint8Array): string {
    const hash = sha256Hex(bytes)
    const path = this.#path(hash)
    if (existsSync(path)) return hash
    mkdirSync(dirname(path), { recursive: true })
    const tmp = `${path}.${randomUUID()}.tmp`
    try {
      writeFileSync(tmp, bytes)
      renameSync(tmp, path)
    } catch (e) {
      try {
        unlinkSync(tmp)
      } catch {}
      throw e
    }
    return hash
  }

  get(hash: string): Uint8Array {
    return readFileSync(this.#path(hash))
  }

  has(hash: string): boolean {
    return HASH.test(hash) && existsSync(this.#path(hash))
  }
}
