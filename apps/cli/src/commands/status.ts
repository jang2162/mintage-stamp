import type { Command } from 'commander'
import { ORG_BASE } from '@mintage/core/light'
import type { ConfigResponse, JobsResponse, OutputInfo, SourceInfo } from '@mintage/core/light'
import { ApiClient } from '../client.ts'
import { readToken } from '../credentials.ts'
import { CliError } from '../errors.ts'
import type { Io } from '../io.ts'
import { readLock } from '../lock.ts'
import { planPull } from '../plan-pull.ts'
import { loadProject, resolveServer } from '../project.ts'
import { diskHasher } from './pull.ts'

/** 공통 판(언어 없이 선언한 원본)의 locale. 서버의 SourceInfo 와 같다. */
const COMMON = '*'

export type StatusResult = {
  upToDate: boolean
  /** 서버 설정의 판 번호. */
  configVersion: number
  /** 서버 설정에 있지만 이 레포의 outputs 에 없는 프로필과, 그 프로필의 생성 실패. 정보일 뿐 최신 여부에 들지 않는다. */
  unpulled: { profiles: string[]; failed: { id: string; error: string | null }[] }
  /**
   * `<slot>[<locale>] <path>` 꼴. changed 는 서버와 해시가 다르거나 서버에 없는 것(아직 push 안 함).
   * missing 은 로컬에 없는 원본이다. 서버가 원본의 정본 보관소라 원본을 커밋하지 않는 레포도 있으므로 안내로만 낸다.
   */
  sources: { changed: string[]; missing: string[] }
  /** 이 레포가 받는 프로필의 산출물만. */
  outputs: { pending: string[]; failed: { id: string; error: string | null; notes: string[] }[] }
  /** 대체 표시 등 생성에 붙은 안내. 문제로 세지 않는다. */
  notes: { id: string; notes: string[] }[]
  /** 서버의 결과가 받은 것과 다르다(pull 이 받거나 지울 것). */
  stale: string[]
  /** 디스크가 잠금과 다르다. */
  modified: string[]
  errors: { path: string; message: string }[]
  jobs: { pending: number; done: boolean }
}

export function registerStatus(program: Command, io: Io): void {
  program
    .command('status')
    .description('Compare local sources and pulled files with the server')
    .option('--server <url>', 'server URL (overrides mintage.json and MINTAGE_SERVER)')
    .option('--json', 'print machine-readable JSON')
    .action(async (opts: { server?: string; json?: boolean }) => {
      const { root, repo } = loadProject(io.cwd)
      const server = resolveServer({ flag: opts.server, repo, env: io.env })
      const client = new ApiClient(server, readToken(server, io.env), io.fetch)
      await client.checkApi()
      const base = `${ORG_BASE}/projects/${repo.project}`
      const [outputs, sources, jobs, config] = await Promise.all([
        client.getList<OutputInfo>(`${base}/outputs`),
        client.getList<SourceInfo>(`${base}/sources`),
        client.getJson<JobsResponse>(`${base}/jobs`),
        client.getJson<ConfigResponse>(`${base}/config`),
      ])
      const disk = diskHasher(root)
      const lock = readLock(root)

      const remote = new Map(sources.map((s) => [`${s.slot}\u0000${s.locale}`, s.hash]))
      const changed: string[] = []
      const missing: string[] = []
      const sourceErrors: { path: string; message: string }[] = []
      for (const [slot, decl] of Object.entries(repo.sources)) {
        const entries = typeof decl === 'string' ? [[COMMON, decl] as const] : Object.entries(decl)
        for (const [locale, path] of entries) {
          const label = `${slot}[${locale}] ${path}`
          let hash: string | null
          try {
            hash = disk(path)
          } catch (e) {
            sourceErrors.push({ path, message: (e as Error).message })
            continue
          }
          if (hash === null) missing.push(label)
          else if (remote.get(`${slot}\u0000${locale}`) !== hash) changed.push(label)
        }
      }

      const plan = planPull(outputs, repo, lock, disk)
      const stale = new Set<string>()
      for (const t of plan.targets) if (lock?.files[t.path]?.filesFingerprint !== t.filesFingerprint) stale.add(t.path)
      for (const p of plan.download) stale.add(p.path)
      for (const p of plan.remove) stale.add(p)
      for (const e of plan.errors) stale.delete(e.path)

      // 못 읽는 경로는 planPull 이 이미 errors 에 넣었다.
      const failing = new Set(plan.errors.map((e) => e.path))
      const lockErrors: { path: string; message: string }[] = []
      const modified: string[] = []
      for (const [path, e] of Object.entries(lock?.files ?? {})) {
        if (failing.has(path)) continue
        try {
          if (disk(path) !== e.hash) modified.push(path)
        } catch (err) {
          // planPull 이 읽지 않은 잠금 항목(keepLocked 등)이 디렉터리가 된 경우. 경로별 오류로 두고 계속 간다.
          lockErrors.push({ path, message: (err as Error).message })
        }
      }

      const pulled = (profile: string) => Object.hasOwn(repo.outputs, profile)
      const mine = outputs.filter((o) => pulled(o.key.profile))
      const result: StatusResult = {
        upToDate: false,
        configVersion: config.version,
        unpulled: {
          profiles: Object.keys(config.config.profiles)
            .filter((p) => !pulled(p))
            .sort(),
          failed: outputs.filter((o) => !pulled(o.key.profile) && o.status === 'failed').map((o) => ({ id: o.id, error: o.error })),
        },
        sources: { changed, missing },
        outputs: {
          pending: mine.filter((o) => o.status === 'pending').map((o) => o.id),
          failed: mine.filter((o) => o.status === 'failed').map((o) => ({ id: o.id, error: o.error, notes: o.notes })),
        },
        notes: mine.filter((o) => o.notes.length > 0).map((o) => ({ id: o.id, notes: o.notes })),
        stale: [...stale].sort(),
        modified: modified.sort(),
        errors: [...sourceErrors, ...plan.errors, ...lockErrors],
        jobs: { pending: jobs.pending, done: jobs.done },
      }
      result.upToDate =
        changed.length + result.outputs.pending.length + result.outputs.failed.length === 0 &&
        result.stale.length + result.modified.length + result.errors.length === 0

      if (opts.json) {
        io.stdout(`${JSON.stringify(result, null, 2)}\n`)
      } else {
        const lines = [
          `config v${result.configVersion}`,
          ...(result.unpulled.profiles.length > 0 ? [`not pulled by this repo: ${result.unpulled.profiles.join(', ')}`] : []),
          ...changed.map((s) => `changed locally: source ${s}`),
          ...missing.map((s) => `not present locally (run mintage capture): source ${s}`),
          ...result.outputs.pending.map((id) => `pending: ${id}`),
          ...result.outputs.failed.map((f) => `failed: ${f.id}: ${f.error ?? 'unknown error'}`),
          ...result.unpulled.failed.map((f) => `failed (not pulled by this repo): ${f.id}: ${f.error ?? 'unknown error'}`),
          ...result.notes.flatMap((o) => o.notes.map((n) => `note: ${o.id}: ${n}`)),
          ...result.stale.map((p) => `stale: ${p}`),
          ...result.modified.map((p) => `modified locally: ${p}`),
          ...result.errors.map((e) => `error: ${e.path}: ${e.message}`),
        ]
        if (result.upToDate) lines.push('up to date')
        io.stdout(`${lines.join('\n')}\n`)
      }
      if (!result.upToDate) throw new CliError(1, 'not up to date')
    })
}
