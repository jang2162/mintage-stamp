import { spawn } from 'node:child_process'
import type { Command } from 'commander'
import { CliError } from '../errors.ts'
import type { Io } from '../io.ts'
import { loadProject } from '../project.ts'

export type CaptureOptions = {
  /** stdout 을 기계용 JSON 에 비워 둔다 — 캡처의 stdout 도 stderr 로 흘린다. */
  json?: boolean
}

/**
 * mintage.json 의 capture 를 그 디렉터리에서 `/bin/sh -c` 로 돌린다. Windows 는 다루지 않는다. capture 가 없으면 사용법 오류다.
 * 환경에 MINTAGE_LOCALES 를 더한다 — sources 의 언어별 경로에 나오는 언어를 처음 나온 차례로 쉼표로 이은 것.
 * 프로젝트 언어 목록은 서버 설정에 있지만, 캡처가 만들어야 하는 것은 이 레포가 올릴 파일이고 오프라인에서도 돌아야 한다.
 */
export async function capture(io: Io, opts: CaptureOptions = {}): Promise<void> {
  const { root, repo } = loadProject(io.cwd)
  const command = repo.capture
  if (!command) throw new CliError(2, 'no "capture" command in mintage.json')
  const locales = new Set(Object.values(repo.sources).flatMap((decl) => (typeof decl === 'string' ? [] : Object.keys(decl))))
  const env = { ...io.env, MINTAGE_LOCALES: [...locales].join(',') }
  const out = opts.json ? io.stderr : io.stdout

  const result = await new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve, reject) => {
    const child = spawn('/bin/sh', ['-c', command], { cwd: root, env, stdio: ['inherit', 'pipe', 'pipe'] })
    // utf8 로 받으면 청크 경계에서 여러 바이트 글자가 잘리지 않는다.
    child.stdout.setEncoding('utf8').on('data', (s: string) => out(s))
    child.stderr.setEncoding('utf8').on('data', (s: string) => io.stderr(s))
    child.on('error', reject)
    child.on('close', (code, signal) => resolve({ code, signal }))
  }).catch((e: unknown) => {
    throw new CliError(1, `capture could not start: ${(e as Error).message}`)
  })

  if (result.code !== 0) {
    throw new CliError(1, result.code === null ? `capture failed (signal ${result.signal})` : `capture failed (exit ${result.code})`)
  }
}

export function registerCapture(program: Command, io: Io): void {
  program
    .command('capture')
    .description('Run the "capture" command from mintage.json')
    .action(async () => {
      await capture(io)
    })
}
