import { mkdirSync, readFileSync, renameSync, existsSync, writeFileSync, unlinkSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { sha256Hex } from '@mintage/core'

const HASH = /^[0-9a-f]{64}$/
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/

/** 조직마다 나뉜 파일 저장소. 폴더는 `<DATA_DIR>/orgs/<orgId>/blobs/` 다. 조직끼리는 내용이 같아도 파일을 나눠 쓰지 않는다. */
export class BlobStorage {
  readonly #dataDir: string

  constructor(dataDir: string) {
    this.#dataDir = dataDir
  }

  /** orgId 는 요청이 보낸 값이 아니라 서버가 확인한 조직의 것이어야 한다. */
  forOrg(orgId: string): BlobStore {
    if (!UUID.test(orgId)) throw new Error('조직 id 가 UUID 가 아니다')
    return new BlobStore(join(this.#dataDir, 'orgs', orgId, 'blobs'))
  }
}

/** 조직 하나의 파일. 이름은 내용의 SHA-256 이다. 있는 파일은 고치지 않는다. 서버에서는 `BlobStorage.forOrg` 로만 얻는다. */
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
