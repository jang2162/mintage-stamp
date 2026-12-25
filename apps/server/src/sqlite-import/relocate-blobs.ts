import { copyFileSync, existsSync, linkSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statfsSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { sha256Hex } from '@mintage/core'
import { SqliteImportError } from './error.ts'

/**
 * 0.1.0 의 `blobs/` 를 기본 조직의 폴더에 잇는다.
 *
 * 하드 링크라 용량이 늘지 않고, 옛 폴더는 그대로 남아 0.1.0 으로 되돌릴 수 있다. 두 버전 모두 있는 파일을 고치지 않으므로 한 파일을 함께 가리켜도 된다.
 */

const HASH = /^[0-9a-f]{64}$/
/** 하드 링크를 만들 수 없는 파일 시스템이나 권한. 다른 오류는 그대로 던진다. */
const NO_LINK = new Set(['EXDEV', 'EPERM', 'EOPNOTSUPP', 'ENOTSUP', 'ENOSYS', 'EMLINK'])

export type RelocateIo = {
  link(from: string, to: string): void
  /** 폴더가 있는 디스크에 쓸 수 있는 바이트 수. */
  free(dir: string): number
}

const realIo: RelocateIo = {
  link: linkSync,
  free: (dir) => {
    const { bavail, bsize } = statfsSync(dir)
    return bavail * bsize
  },
}

export type RelocateResult = { linked: number; copied: number; existing: number }

const pathOf = (root: string, hash: string): string => join(root, 'sha256', hash.slice(0, 2), hash.slice(2, 4), hash)
export const oldBlobs = (dataDir: string): string => join(dataDir, 'blobs')
export const orgBlobs = (dataDir: string, orgId: string): string => join(dataDir, 'orgs', orgId, 'blobs')

/** 폴더에 있는 blob 의 해시. 쓰다 만 임시 파일과 다른 파일은 뺀다. */
function hashesIn(root: string): string[] {
  if (!existsSync(join(root, 'sha256'))) return []
  return readdirSync(join(root, 'sha256'), { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && HASH.test(e.name) && join(e.parentPath, e.name) === pathOf(root, e.name))
    .map((e) => e.name)
}

/** 도중에 멈춰도 다시 부르면 남은 것만 잇는다. 이을 자리가 모자라면 복사를 시작하기 전에 던진다. */
export function relocateBlobs(dataDir: string, orgId: string, io: RelocateIo = realIo): RelocateResult {
  const from = oldBlobs(dataDir)
  const to = orgBlobs(dataDir, orgId)
  const result: RelocateResult = { linked: 0, copied: 0, existing: 0 }
  const toCopy: string[] = []
  for (const hash of hashesIn(from)) {
    const source = pathOf(from, hash)
    const target = pathOf(to, hash)
    // 복사는 임시 이름으로 하고 바꿔 넣으므로 있으면 온전하다.
    if (existsSync(target)) {
      result.existing++
      continue
    }
    mkdirSync(dirname(target), { recursive: true })
    try {
      io.link(source, target)
      result.linked++
    } catch (e) {
      if (!NO_LINK.has((e as NodeJS.ErrnoException).code ?? '')) throw e
      toCopy.push(hash)
    }
  }
  if (toCopy.length === 0) return result

  const need = toCopy.reduce((sum, hash) => sum + statSync(pathOf(from, hash)).size, 0)
  const free = io.free(dataDir)
  if (need > free) {
    const mb = (n: number) => Math.ceil(n / 1024 / 1024)
    throw new SqliteImportError(
      `SQLite 데이터를 가져오지 않았습니다. 이 디스크는 하드 링크를 지원하지 않아 파일을 복사해야 하는데 공간이 부족합니다(필요 ${mb(need)}MB, 남음 ${mb(free)}MB). 공간을 늘리고 다시 실행하세요. PostgreSQL에는 아무것도 저장하지 않았습니다.`,
    )
  }
  for (const hash of toCopy) {
    const target = pathOf(to, hash)
    const tmp = `${target}.import.tmp`
    try {
      copyFileSync(pathOf(from, hash), tmp)
      renameSync(tmp, target)
    } catch (e) {
      rmSync(tmp, { force: true })
      throw e
    }
    result.copied++
  }
  return result
}

/** hashes 가운데 조직의 폴더에 없는 것. */
export function missingIn(dataDir: string, orgId: string, hashes: string[]): string[] {
  return hashes.filter((h) => !existsSync(pathOf(orgBlobs(dataDir, orgId), h)))
}

/** 조직의 폴더에서 내용이 이름과 다른 파일. 모두 읽으므로 파일이 많으면 오래 걸린다. */
export function corruptIn(dataDir: string, orgId: string, hashes: string[]): string[] {
  const root = orgBlobs(dataDir, orgId)
  return hashes.filter((h) => existsSync(pathOf(root, h)) && sha256Hex(readFileSync(pathOf(root, h))) !== h)
}
