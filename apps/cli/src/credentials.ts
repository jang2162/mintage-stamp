import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { CliError } from './errors.ts'

type Env = Record<string, string | undefined>
/** default 는 마지막으로 로그인한 서버. 다른 곳에서 서버가 정해지지 않을 때 쓴다. */
type CredentialsFile = { default?: string; servers: Record<string, { token: string }> }

function configDir(env: Env): string {
  return join(env.XDG_CONFIG_HOME || join(env.HOME || homedir(), '.config'), 'mintage')
}

export function credentialsPath(env: Env): string {
  return join(configDir(env), 'credentials.json')
}

/** 토큰은 서버 origin 별로 저장한다 — 경로나 끝 / 가 달라도 같은 서버다. */
function originOf(server: string): string {
  try {
    return new URL(server).origin
  } catch {
    throw new CliError(2, `server must be an http(s) URL: ${server}`)
  }
}

function readFile(env: Env): CredentialsFile {
  const path = credentialsPath(env)
  let text: string
  try {
    text = readFileSync(path, 'utf8')
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { servers: {} }
    throw e
  }
  try {
    const parsed = JSON.parse(text) as Partial<CredentialsFile>
    if (parsed && typeof parsed.servers === 'object' && parsed.servers !== null) {
      return typeof parsed.default === 'string' ? { default: parsed.default, servers: parsed.servers } : { servers: parsed.servers }
    }
  } catch {
    // 아래에서 같은 오류로 알린다.
  }
  throw new CliError(2, `${path} is not a valid credentials file`, 'fix or delete it, then run mintage login')
}

/** MINTAGE_TOKEN 이 있으면 그것, 없으면 자격 파일의 이 서버 몫. 없으면 null. */
export function readToken(server: string, env: Env): string | null {
  if (env.MINTAGE_TOKEN) return env.MINTAGE_TOKEN
  return readFile(env).servers[originOf(server)]?.token ?? null
}

/** 자격 파일의 기본 서버. 없으면 null. */
export function readDefaultServer(env: Env): string | null {
  return readFile(env).default ?? null
}

/** 디렉터리 700, 파일 600. 같은 디렉터리 임시 파일에 쓰고 rename 해 반쯤 쓴 파일을 남기지 않는다. */
export function saveToken(server: string, token: string, env: Env): void {
  const dir = configDir(env)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  chmodSync(dir, 0o700)
  const data = readFile(env)
  data.servers[originOf(server)] = { token }
  data.default = server
  const path = credentialsPath(env)
  const tmp = `${path}.${process.pid}.tmp`
  writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 })
  chmodSync(tmp, 0o600)
  renameSync(tmp, path)
}
