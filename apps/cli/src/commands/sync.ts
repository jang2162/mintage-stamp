import { InvalidArgumentError, type Command } from 'commander'
import { ORG_BASE } from '@mintage/core/light'
import type { JobsResponse } from '@mintage/core/light'
import { ApiClient } from '../client.ts'
import { readToken } from '../credentials.ts'
import { CliError } from '../errors.ts'
import type { Io } from '../io.ts'
import { profileOf } from '../plan-pull.ts'
import { loadProject, resolveServer } from '../project.ts'
import { capture } from './capture.ts'
import { failIfPullFailed, pull, type PullResult } from './pull.ts'
import { push, type PushResult } from './push.ts'

const DEFAULT_TIMEOUT = 600
/** 서버가 받는 jobs?wait 의 최대(초). */
const MAX_WAIT = 60

export type SyncResult = { captured: boolean; push: PushResult; jobs: JobsResponse; pull: PullResult }

type SyncOptions = { server?: string; capture: boolean; timeout: number; json?: boolean }

function seconds(value: string): number {
  const n = Number(value)
  if (!Number.isInteger(n) || n <= 0) throw new InvalidArgumentError('must be a positive whole number of seconds')
  return n
}

/** 작업이 끝나거나 timeout 초가 다할 때까지 jobs?wait 를 되풀이한다. 기다리는 시간은 남은 시간을 넘지 않는다. */
async function waitJobs(io: Io, client: ApiClient, project: string, timeout: number): Promise<JobsResponse> {
  const deadline = Date.now() + timeout * 1000
  for (;;) {
    const left = Math.floor((deadline - Date.now()) / 1000)
    const jobs = await client.getJson<JobsResponse>(`${ORG_BASE}/projects/${project}/jobs?wait=${Math.max(0, Math.min(MAX_WAIT, left))}`)
    if (jobs.done) return jobs
    io.stderr(`waiting: ${jobs.pending} pending\n`)
    if (Date.now() >= deadline || left <= 0) return jobs
  }
}

export function registerSync(program: Command, io: Io): void {
  program
    .command('sync')
    .description('Capture, push, wait for generation, then pull')
    .option('--server <url>', 'server URL (overrides mintage.json and MINTAGE_SERVER)')
    .option('--no-capture', 'skip the capture command')
    .option('--timeout <s>', 'seconds to wait for generation', seconds, DEFAULT_TIMEOUT)
    .option('--json', 'print machine-readable JSON')
    .action(async (opts: SyncOptions) => {
      const { repo } = loadProject(io.cwd)
      const server = resolveServer({ flag: opts.server, repo, env: io.env })
      const client = new ApiClient(server, readToken(server, io.env), io.fetch)
      // 캡처는 오래 걸릴 수 있으니 서버가 맞는지 먼저 본다.
      await client.checkApi()
      const captured = opts.capture && repo.capture !== undefined
      if (captured) await capture(io, { json: opts.json })

      const pushed = await push(io, { server: opts.server, json: opts.json })
      const jobs = await waitJobs(io, client, repo.project, opts.timeout)
      // 시간이 다했어도 끝난 것은 받는다.
      const pulled = await pull(io, { server: opts.server, json: opts.json })

      // 실패한 산출물은 pull 이 서버 목록으로 이미 알렸다. 그 뒤에 실패한 것만 더 찍는다.
      // 이 레포가 받지 않는 프로필의 실패는 pull 과 같이 세지 않는다.
      const reported = new Set(pulled.failedOutputs.map((o) => o.id))
      const unreported = jobs.failed.filter((f) => !reported.has(f.outputId) && Object.hasOwn(repo.outputs, profileOf(f.outputId)))
      for (const f of unreported) io.stderr(`failed: ${f.outputId}: ${f.error}\n`)
      if (opts.json) {
        const out: SyncResult = { captured, push: pushed, jobs, pull: pulled }
        io.stdout(`${JSON.stringify(out, null, 2)}\n`)
      }
      if (!jobs.done) throw new CliError(1, `timed out with ${jobs.pending} pending`)
      if (unreported.length > 0) throw new CliError(1, `${unreported.length} output(s) failed`)
      failIfPullFailed(pulled)
    })
}
