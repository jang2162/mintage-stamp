import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { CliError } from './errors.ts'
import { writeFileAtomic } from './fsafe.ts'

export type LockFile = {
  version: 1
  server: string
  project: string
  files: Record<string, { outputId: string; hash: string; filesFingerprint: string }>
}

const LOCK_NAME = 'mintage-lock.json'

function bad(detail: string): CliError {
  return new CliError(2, `invalid ${LOCK_NAME}: ${detail}`, `Fix or delete ${LOCK_NAME}`)
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

export function readLock(root: string): LockFile | null {
  let text: string
  try {
    text = readFileSync(join(root, LOCK_NAME), 'utf8')
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw e
  }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw bad('not JSON')
  }
  if (!isRecord(raw) || raw.version !== 1) throw bad('unsupported version')
  if (typeof raw.server !== 'string' || typeof raw.project !== 'string' || !isRecord(raw.files)) {
    throw bad('unexpected shape')
  }
  const files: LockFile['files'] = {}
  for (const [k, v] of Object.entries(raw.files)) {
    if (!isRecord(v) || typeof v.outputId !== 'string' || typeof v.hash !== 'string' || typeof v.filesFingerprint !== 'string') {
      throw bad(`bad entry ${k}`)
    }
    files[k] = { outputId: v.outputId, hash: v.hash, filesFingerprint: v.filesFingerprint }
  }
  return { version: 1, server: raw.server, project: raw.project, files }
}

export function writeLock(root: string, lock: LockFile): void {
  const files: LockFile['files'] = {}
  for (const k of Object.keys(lock.files).sort()) {
    const f = lock.files[k]!
    files[k] = { outputId: f.outputId, hash: f.hash, filesFingerprint: f.filesFingerprint }
  }
  const out = { version: 1, server: lock.server, project: lock.project, files }
  writeFileAtomic(join(root, LOCK_NAME), new TextEncoder().encode(`${JSON.stringify(out, null, 2)}\n`))
}
