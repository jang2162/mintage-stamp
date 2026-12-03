import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runCli } from '../../src/cli.ts'
import { testIo } from './io.ts'
import type { TestServer } from './server.ts'

export const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), '../../../../packages/core/test/fixtures')
export const IMAGES = join(FIXTURES, 'images')

export type Repo = { dir: string; config: Record<string, unknown>; write(m: unknown): void }

const readJson = (name: string) => JSON.parse(readFileSync(join(FIXTURES, name), 'utf8')) as Record<string, unknown>

/** 서버 몫 설정의 예시. 부를 때마다 새 객체라 고쳐 써도 된다. */
export const projectConfig = (): Record<string, unknown> => readJson('project-config.example.json')

/** 예시 레포 설정(mintage.json)과 고정 이미지를 임시 레포에 복사한다. 만든 디렉터리는 dirs 에 넣는다. */
export function makeRepo(srv: TestServer, project: string, dirs: string[]): Repo {
  const dir = mkdtempSync(join(tmpdir(), 'mintage-cli-repo-'))
  dirs.push(dir)
  mkdirSync(join(dir, '.git'))
  const config = readJson('repo-config.example.json')
  config.server = srv.url
  config.project = project
  const copy = (from: string, to: string) => {
    mkdirSync(dirname(join(dir, to)), { recursive: true })
    copyFileSync(join(IMAGES, from), join(dir, to))
  }
  copy('logo.svg', 'brand/logo.svg')
  for (const l of ['ko', 'en']) {
    copy('screen-portrait.png', `temp/captures/${l}/home.png`)
    copy('screen-portrait.png', `temp/captures/${l}/list.png`)
  }
  const write = (m: unknown) => writeFileSync(join(dir, 'mintage.json'), `${JSON.stringify(m, null, 2)}\n`)
  write(config)
  return { dir, config, write }
}

/** 관리 토큰으로 서버 API 를 부른다. body 가 문자열·바이트가 아니면 JSON 으로 보낸다. */
export async function api(
  srv: TestServer,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<Response> {
  const raw = body === undefined || typeof body === 'string' || body instanceof Uint8Array
  return fetch(`${srv.url}/api/v1${path}`, {
    method,
    headers: { Authorization: `Bearer ${srv.adminToken}`, ...(raw ? {} : { 'content-type': 'application/json' }), ...headers },
    body: raw ? (body as BodyInit | undefined) : JSON.stringify(body),
  })
}

export async function configVersion(srv: TestServer, project: string): Promise<number> {
  return ((await (await api(srv, 'GET', `/projects/${project}/config`)).json()) as { version: number }).version
}

/** 프로젝트를 만들고 서버 설정을 config 로 한 판 저장한다. 저장된 판을 돌려준다. */
export async function seedProject(srv: TestServer, project: string, config: unknown = projectConfig()): Promise<number> {
  await api(srv, 'PUT', `/projects/${project}`, {})
  const current = await configVersion(srv, project)
  const res = await api(srv, 'PUT', `/projects/${project}/config`, config, { 'If-Match': `"v${current}"` })
  if (res.status !== 200) throw new Error(`seed config: HTTP ${res.status} ${await res.text()}`)
  return ((await res.json()) as { version: number }).version
}

/** 고정 이미지 하나를 원본으로 올린다. locale 이 없으면 공통 판이다. */
export async function uploadSource(srv: TestServer, project: string, slot: string, image: string, locale?: string): Promise<void> {
  const query = locale ? `?locale=${locale}` : ''
  const res = await api(srv, 'PUT', `/projects/${project}/sources/${slot}${query}`, new Uint8Array(readFileSync(join(IMAGES, image))))
  if (!res.ok) throw new Error(`upload ${slot}: HTTP ${res.status}`)
}

export async function run(
  dir: string,
  srv: TestServer,
  args: string[],
  fetchImpl?: typeof fetch,
  env: Record<string, string> = {},
): Promise<{ code: number; out: string; err: string }> {
  const io = testIo(dir, { MINTAGE_TOKEN: srv.pushToken, XDG_CONFIG_HOME: join(dir, '.config'), ...env })
  if (fetchImpl) io.fetch = fetchImpl
  const code = await runCli(args, io)
  return { code, out: io.out.join(''), err: io.err.join('') }
}

export async function waitJobs(srv: TestServer, project: string): Promise<void> {
  for (;;) {
    const res = await fetch(`${srv.url}/api/v1/projects/${project}/jobs?wait=30`, {
      headers: { Authorization: `Bearer ${srv.pushToken}` },
    })
    if (((await res.json()) as { done: boolean }).done) return
  }
}

/** dir 아래의 파일을 레포 기준 상대 경로로 모두 돌려준다(.git·.config 제외). */
export function listFiles(dir: string): string[] {
  const out: string[] = []
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const abs = join(d, e.name)
      if (e.isDirectory()) {
        if (d === dir && (e.name === '.git' || e.name === '.config')) continue
        walk(abs)
      } else {
        out.push(relative(dir, abs))
      }
    }
  }
  walk(dir)
  return out.sort()
}

/** 서버 설정을 받아 fn 으로 고친 뒤 지금 판에 맞춰 저장한다. 저장된 판을 돌려준다. */
export async function editConfig(srv: TestServer, project: string, fn: (config: Record<string, unknown>) => void): Promise<number> {
  const { version, config } = (await (await api(srv, 'GET', `/projects/${project}/config`)).json()) as {
    version: number
    config: Record<string, unknown>
  }
  fn(config)
  const res = await api(srv, 'PUT', `/projects/${project}/config`, config, { 'If-Match': `"v${version}"` })
  if (res.status !== 200) throw new Error(`edit config: HTTP ${res.status} ${await res.text()}`)
  return ((await res.json()) as { version: number }).version
}
