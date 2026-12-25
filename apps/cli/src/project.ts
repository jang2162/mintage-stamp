import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { ORG_BASE, ConfigError, parseRepoConfig, type RepoConfig } from '@mintage/core/light'
import { ApiClient } from './client.ts'
import { readDefaultServer, readToken } from './credentials.ts'
import { CliError, issueLines } from './errors.ts'
import { resolveInside } from './fsafe.ts'

export const MANIFEST_FILE = 'mintage.json'

const NO_SERVER = 'no server configured'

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

export function loadProject(cwd: string): { root: string; repo: RepoConfig; raw: unknown } {
  const { root, manifestPath } = findProject(cwd)
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(manifestPath, 'utf8'))
  } catch (e) {
    throw new CliError(2, `${manifestPath} is not valid JSON: ${(e as Error).message}`)
  }
  try {
    return { root, repo: parseRepoConfig(raw), raw }
  } catch (e) {
    if (e instanceof ConfigError) throw new CliError(2, `${manifestPath} is invalid:\n${issueLines(e.issues)}`)
    throw e
  }
}

/** --server > mintage.json 의 server > MINTAGE_SERVER > 자격 파일의 기본 서버. 끝의 / 는 뗀다. */
export function resolveServer(opts: { flag?: string; repo?: RepoConfig; env: Record<string, string | undefined> }): string {
  const raw = opts.flag || opts.repo?.server || opts.env.MINTAGE_SERVER || readDefaultServer(opts.env)
  if (!raw) {
    throw new CliError(2, NO_SERVER, 'pass --server, set "server" in mintage.json, set MINTAGE_SERVER, or run mintage login --server <url>')
  }
  if (!/^https?:\/\/\S+$/.test(raw)) throw new CliError(2, `server must be an http(s) URL: ${raw}`)
  return raw.replace(/\/+$/, '')
}

/** 레포 밖에서도 도는 명령(presets·preset)의 서버. mintage.json 이 없거나 깨졌으면 그것만 건너뛰고 resolveServer 와 같다. */
export function serverAnywhere(flag: string | undefined, io: { cwd: string; env: Record<string, string | undefined> }): string {
  let repo: RepoConfig | undefined
  try {
    repo = loadProject(io.cwd).repo
  } catch {
    // 레포 밖이다.
  }
  return resolveServer({ flag, repo, env: io.env })
}

/** serverAnywhere 와 같되 서버가 정해지지 않았으면 null. */
export function optionalServer(flag: string | undefined, io: { cwd: string; env: Record<string, string | undefined> }): string | null {
  try {
    return serverAnywhere(flag, io)
  } catch (e) {
    if (e instanceof CliError && e.message === NO_SERVER) return null
    throw e
  }
}

/**
 * 명령 인자로 받은 파일 경로(cwd 기준)를 레포 안의 절대 경로로 바꾼다. 밖이면 사용법 오류다.
 * resolveInside 를 거쳐 심볼릭 링크로 밖을 가리키는 경로도 막는다.
 */
export function repoFile(root: string, cwd: string, file: string): string {
  const rel = relative(root, resolve(cwd, file))
  try {
    return resolveInside(root, rel)
  } catch (e) {
    if (e instanceof CliError) throw new CliError(2, `${file} must be a file inside the repository (${root})`)
    throw e
  }
}

/** mintage.json 의 프로젝트에 붙는다. API 판을 확인한 클라이언트와 프로젝트 API 의 기준 경로를 돌려준다. */
export async function connectProject(
  io: { cwd: string; env: Record<string, string | undefined>; fetch?: typeof fetch },
  flag: string | undefined,
): Promise<{ root: string; repo: RepoConfig; client: ApiClient; base: string }> {
  const { root, repo } = loadProject(io.cwd)
  const server = resolveServer({ flag, repo, env: io.env })
  const client = new ApiClient(server, readToken(server, io.env), io.fetch)
  await client.checkApi()
  return { root, repo, client, base: `${ORG_BASE}/projects/${repo.project}` }
}
