import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runCli } from '../../src/cli.ts'
import { testIo } from './io.ts'
import type { TestServer } from './server.ts'

export const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), '../../../../packages/core/test/fixtures')
export const IMAGES = join(FIXTURES, 'images')

export type Repo = { dir: string; manifest: Record<string, unknown>; write(m: unknown): void }

/** 예시 매니페스트와 고정 이미지를 임시 레포에 복사한다. 만든 디렉터리는 dirs 에 넣는다. */
export function makeRepo(srv: TestServer, project: string, dirs: string[]): Repo {
  const dir = mkdtempSync(join(tmpdir(), 'mintage-cli-repo-'))
  dirs.push(dir)
  mkdirSync(join(dir, '.git'))
  const manifest = JSON.parse(readFileSync(join(FIXTURES, 'manifest.example.json'), 'utf8')) as Record<string, unknown>
  manifest.server = srv.url
  manifest.project = project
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
  write(manifest)
  return { dir, manifest, write }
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
