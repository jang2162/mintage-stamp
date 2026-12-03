import { createHash, randomBytes } from 'node:crypto'
import {
  closeSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeSync,
} from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { CliError } from './errors.ts'

function unsafe(rel: string): CliError {
  return new CliError(1, `unsafe path: ${rel}`)
}

function isInside(root: string, abs: string): boolean {
  const r = relative(root, abs)
  return r !== '' && r !== '..' && !r.startsWith(`..${sep}`) && !isAbsolute(r)
}

/** 가장 깊은 기존 조상의 실경로에 아직 없는 나머지를 붙인다. */
function realWithTail(abs: string): string {
  let cur = abs
  const tail: string[] = []
  for (;;) {
    try {
      return join(realpathSync(cur), ...tail.reverse())
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code
      if (code !== 'ENOENT' && code !== 'ENOTDIR') throw e
      const parent = dirname(cur)
      if (parent === cur) return abs
      tail.push(basename(cur))
      cur = parent
    }
  }
}

/** `rel` 을 `root` 안의 절대 경로로 바꾼다. 밖으로 나가거나 root 자체면 거부한다. */
export function resolveInside(root: string, rel: string): string {
  if (rel === '' || rel === '.' || rel.includes('\\') || /^[A-Za-z]:/.test(rel) || isAbsolute(rel)) {
    throw unsafe(rel)
  }
  const abs = resolve(root, rel)
  if (!isInside(resolve(root), abs)) throw unsafe(rel)
  if (!isInside(realpathSync(root), realWithTail(abs))) throw unsafe(rel)
  return abs
}

function isDirectory(abs: string): boolean {
  try {
    return lstatSync(abs).isDirectory()
  } catch {
    return false
  }
}

/** 같은 디렉터리의 임시 파일에 쓰고 rename 한다. */
export function writeFileAtomic(abs: string, bytes: Uint8Array): void {
  if (isDirectory(abs)) throw new CliError(1, `cannot write over a directory: ${abs}`)
  const dir = dirname(abs)
  mkdirSync(dir, { recursive: true })
  const tmp = join(dir, `.${basename(abs)}.mintage-tmp-${randomBytes(6).toString('hex')}`)
  try {
    const fd = openSync(tmp, 'wx', 0o644)
    try {
      writeSync(fd, bytes)
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
    renameSync(tmp, abs)
  } catch (e) {
    rmSync(tmp, { force: true })
    throw e
  }
}

export function hashFile(abs: string): string | null {
  try {
    return createHash('sha256').update(readFileSync(abs)).digest('hex')
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw e
  }
}

/** 파일 하나만 지운다. 디렉터리는 건드리지 않고 거부하며, 없는 파일은 넘어간다. */
export function removeFileOnly(abs: string): void {
  if (isDirectory(abs)) throw new CliError(1, `refusing to remove a directory: ${abs}`)
  try {
    unlinkSync(abs)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
  }
}
