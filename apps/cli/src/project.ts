import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { builtinPresets, ManifestError, parseManifest, type Manifest } from '@mintage/core/light'
import { CliError, issueLines } from './errors.ts'

export const MANIFEST_FILE = 'mintage.json'

/** cwd 에서 위로 mintage.json 을 찾는다. git 루트(.git 이 있는 디렉터리)나 파일 시스템 루트에서 멈춘다. */
export function findProject(cwd: string): { root: string; manifestPath: string } {
  let dir = cwd
  for (;;) {
    const manifestPath = join(dir, MANIFEST_FILE)
    if (existsSync(manifestPath)) return { root: dir, manifestPath }
    const parent = dirname(dir)
    if (existsSync(join(dir, '.git')) || parent === dir) break
    dir = parent
  }
  throw new CliError(2, `${MANIFEST_FILE} not found`, 'run mintage init')
}

export function loadProject(cwd: string): { root: string; manifest: Manifest; raw: unknown } {
  const { root, manifestPath } = findProject(cwd)
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(manifestPath, 'utf8'))
  } catch (e) {
    throw new CliError(2, `${manifestPath} is not valid JSON: ${(e as Error).message}`)
  }
  try {
    return { root, manifest: parseManifest(raw, builtinPresets), raw }
  } catch (e) {
    if (e instanceof ManifestError) throw new CliError(2, `${manifestPath} is invalid:\n${issueLines(e.issues)}`)
    throw e
  }
}

/** --server > mintage.json 의 server > MINTAGE_SERVER. 끝의 / 는 뗀다. */
export function resolveServer(opts: { flag?: string; manifest?: Manifest; env: Record<string, string | undefined> }): string {
  const raw = opts.flag || opts.manifest?.server || opts.env.MINTAGE_SERVER
  if (!raw) {
    throw new CliError(2, 'no server configured', 'pass --server, set "server" in mintage.json, or set MINTAGE_SERVER')
  }
  if (!/^https?:\/\/\S+$/.test(raw)) throw new CliError(2, `server must be an http(s) URL: ${raw}`)
  return raw.replace(/\/+$/, '')
}
