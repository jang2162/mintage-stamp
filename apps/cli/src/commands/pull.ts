import type { Command } from 'commander'
import { sha256Hex } from '@mintage/core/hash'
import { ORG_BASE } from '@mintage/core/light'
import type { OutputInfo } from '@mintage/core/light'
import { ApiClient } from '../client.ts'
import { readToken } from '../credentials.ts'
import { CliError } from '../errors.ts'
import { hashFile, removeFileOnly, resolveInside, writeFileAtomic } from '../fsafe.ts'
import type { Io } from '../io.ts'
import { readLock, writeLock, type LockFile } from '../lock.ts'
import { planPull, type PullPlan } from '../plan-pull.ts'
import { loadProject, resolveServer } from '../project.ts'

/**
 * 레포 기준 경로의 디스크 해시. 안전하지 않은 경로는 없는 파일로 보고, 쓸 때 resolveInside 가 다시 거부한다.
 * 디렉터리이거나 일반 파일 밑의 경로면 CliError 를 던진다 — planPull 이 그 파일만 오류로 둔다.
 */
export function diskHasher(root: string): (rel: string) => string | null {
  return (rel) => {
    let abs: string
    try {
      abs = resolveInside(root, rel)
    } catch (e) {
      if (e instanceof CliError) return null
      throw e
    }
    try {
      return hashFile(abs)
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code
      if (code === 'EISDIR') throw new CliError(1, 'path is a directory')
      if (code === 'ENOTDIR') throw new CliError(1, 'a parent of the path is not a directory')
      throw e
    }
  }
}

export type PullResult = {
  downloaded: string[]
  /** downloaded 중 잠금에 있었는데 디스크에서 지워져 다시 받은 것. */
  restored: string[]
  removed: string[]
  unchanged: number
  overwriteModified: string[]
  keepModified: string[]
  failed: { path: string; message: string }[]
  /** 서버에서 생성이 실패한 산출물(이 레포가 받는 프로필의 것만). 그 산출물의 옛 파일(있으면)은 그대로 받는다. */
  failedOutputs: { id: string; error: string | null }[]
}

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

export type PullOptions = { server?: string; json?: boolean }

/** pull 결과가 실패면 종료 코드 1 로 끝낸다. 실패 줄은 pull 이 이미 찍었다. */
export function failIfPullFailed(result: PullResult): void {
  const problems = [
    ...(result.failedOutputs.length > 0 ? [`${result.failedOutputs.length} output(s) failed`] : []),
    // 파일별 실패와 경로를 풀지 못한 프로필(outputs.<이름>)을 함께 센다.
    ...(result.failed.length > 0 ? [`${result.failed.length} error(s)`] : []),
  ]
  if (problems.length > 0) throw new CliError(1, problems.join(', '))
}

/**
 * pull 을 실행한다. 파일별 실패는 result.failed 에, 서버에서 실패한 산출물은 result.failedOutputs 에 담아 돌려주고 던지지 않는다 — 종료 코드는 부르는 쪽이 정한다.
 * json 이면 사람용 줄을 찍지 않는다(경고·오류 줄은 stderr 라 그대로 찍는다). sync 도 이것을 부른다.
 */
export async function pull(io: Io, opts: PullOptions): Promise<PullResult> {
  const { root, repo } = loadProject(io.cwd)
  const server = resolveServer({ flag: opts.server, repo, env: io.env })
  const client = new ApiClient(server, readToken(server, io.env), io.fetch)
  await client.checkApi()
  const outputs = await client.getList<OutputInfo>(`${ORG_BASE}/projects/${repo.project}/outputs`)
  const lock = readLock(root)
  const plan: PullPlan = planPull(outputs, repo, lock, diskHasher(root))
  const old = lock?.files ?? {}

  // 받지 못한 파일은 디스크가 그대로이므로 옛 잠금 항목을 둔다.
  const files: LockFile['files'] = {}
  const targets = new Map(plan.targets.map((t) => [t.path, t]))
  const entryFor = (path: string) => {
    const t = targets.get(path)
    return t && { outputId: t.outputId, hash: t.hash, filesFingerprint: t.filesFingerprint }
  }
  for (const path of plan.keep) files[path] = entryFor(path)!
  // 손댄 파일 중 대상인 것(잠금 = 서버)은 계속 추적한다. 대상이 아닌 것은 잠금에서 놓아준다.
  for (const path of plan.keepModified) {
    const e = entryFor(path)
    if (e) files[path] = e
  }
  // 경로를 풀지 못한 프로필의 파일은 잠금에 그대로 둔다.
  for (const path of plan.keepLocked) files[path] = old[path]!
  for (const { path } of plan.errors) if (old[path]) files[path] = old[path]

  const result: PullResult = {
    downloaded: [],
    restored: [],
    removed: [],
    unchanged: plan.keep.length,
    overwriteModified: [],
    keepModified: plan.keepModified,
    failed: [...plan.errors],
    failedOutputs: plan.failedOutputs,
  }

  const disk = diskHasher(root)
  for (const d of plan.download) {
    try {
      const deleted = old[d.path] !== undefined && disk(d.path) === null
      const abs = resolveInside(root, d.path)
      const bytes = await client.getBytes(`${ORG_BASE}/projects/${repo.project}/blobs/${d.hash}`)
      if (sha256Hex(bytes) !== d.hash) throw new CliError(1, `hash mismatch for ${d.path}`)
      writeFileAtomic(abs, bytes)
      files[d.path] = { outputId: d.outputId, hash: d.hash, filesFingerprint: d.filesFingerprint }
      result.downloaded.push(d.path)
      if (deleted) result.restored.push(d.path)
    } catch (e) {
      if (old[d.path]) files[d.path] = old[d.path]
      result.failed.push({ path: d.path, message: message(e) })
    }
  }

  for (const path of plan.remove) {
    try {
      removeFileOnly(resolveInside(root, path))
      result.removed.push(path)
    } catch (e) {
      files[path] = old[path]!
      result.failed.push({ path, message: message(e) })
    }
  }

  writeLock(root, { version: 1, server, project: repo.project, files })

  result.overwriteModified = plan.overwriteModified.filter((p) => result.downloaded.includes(p))
  for (const p of result.overwriteModified) io.stderr(`warning: overwrote locally modified file: ${p}\n`)
  for (const p of result.keepModified) io.stderr(`warning: kept locally modified file: ${p}\n`)
  for (const f of result.failed) io.stderr(`error: ${f.path}: ${f.message}\n`)
  // 받을 것을 다 받은 뒤에 서버에서 실패한 산출물을 알린다.
  for (const o of result.failedOutputs) io.stderr(`failed: ${o.id}: ${o.error ?? 'unknown error'}\n`)

  if (!opts.json) {
    for (const p of result.restored) io.stdout(`restored ${p}\n`)
    io.stdout(`downloaded ${result.downloaded.length}, removed ${result.removed.length}, unchanged ${result.unchanged}\n`)
  }
  return result
}

export function registerPull(program: Command, io: Io): void {
  program
    .command('pull')
    .description('Download generated files and update mintage-lock.json')
    .option('--server <url>', 'server URL (overrides mintage.json and MINTAGE_SERVER)')
    .option('--json', 'print machine-readable JSON')
    .action(async (opts: PullOptions) => {
      const result = await pull(io, opts)
      if (opts.json) io.stdout(`${JSON.stringify(result, null, 2)}\n`)
      failIfPullFailed(result)
    })
}
