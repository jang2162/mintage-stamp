import type { OutputInfo } from '@mintage/core/light'
import type { LockFile } from './lock.ts'

export type PullDownload = { path: string; hash: string; outputId: string; filesFingerprint: string }

export type PullPlan = {
  download: PullDownload[]
  /** 디스크가 이미 서버와 같다. */
  keep: string[]
  /** download 중 디스크의 내용이 잠금과 달라(손댔거나 잠금 밖의 파일) 덮게 되는 것. */
  overwriteModified: string[]
  remove: string[]
  /** 손댄 파일이라 덮지도 지우지도 않는 것. */
  keepModified: string[]
  errors: { path: string; message: string }[]
}

/**
 * 서버 산출물·잠금·디스크를 비교해 pull 이 할 일을 정한다. 순수 함수다.
 * disk 는 레포 기준 경로의 sha256 을, 파일이 없으면 null 을 돌려준다. 던지면 그 경로는 errors 로 간다.
 */
export function planPull(outputs: OutputInfo[], lock: LockFile | null, disk: (rel: string) => string | null): PullPlan {
  const plan: PullPlan = { download: [], keep: [], overwriteModified: [], remove: [], keepModified: [], errors: [] }
  const locked = lock?.files ?? {}
  // 디스크를 못 읽는 경로(디렉터리, 파일 밑의 경로 등)는 그 파일만 오류로 두고 나머지는 계속한다.
  const read = (path: string): string | null | undefined => {
    try {
      return disk(path)
    } catch (e) {
      plan.errors.push({ path, message: e instanceof Error ? e.message : String(e) })
      return undefined
    }
  }

  // pending·failed 산출물의 files 도 대상이다 — 마지막으로 성공한 결과다.
  const targets = new Map<string, PullDownload>()
  const conflicts = new Map<string, string[]>()
  for (const o of outputs) {
    if (o.filesFingerprint === null) continue
    for (const f of o.files) {
      const prev = targets.get(f.path)
      if (prev || conflicts.has(f.path)) {
        const owners = conflicts.get(f.path) ?? [prev!.outputId]
        owners.push(o.id)
        conflicts.set(f.path, owners)
        targets.delete(f.path)
        continue
      }
      targets.set(f.path, { path: f.path, hash: f.hash, outputId: o.id, filesFingerprint: o.filesFingerprint })
    }
  }
  for (const [path, owners] of conflicts) plan.errors.push({ path, message: `produced by both ${owners.join(' and ')}` })

  for (const t of targets.values()) {
    const now = read(t.path)
    if (now === undefined) continue
    const was = locked[t.path]?.hash
    if (now === t.hash) {
      plan.keep.push(t.path)
      continue
    }
    // 지운 파일(null)은 지킬 내용이 없으니 다시 받는다.
    const modified = now !== null && now !== was
    if (was === t.hash && modified) {
      plan.keepModified.push(t.path)
      continue
    }
    plan.download.push(t)
    if (modified) plan.overwriteModified.push(t.path)
  }

  for (const [path, entry] of Object.entries(locked)) {
    if (targets.has(path) || conflicts.has(path)) continue
    const now = read(path)
    if (now === undefined) continue
    // 이미 없는 파일은 잠금에서만 빠진다.
    if (now === null) continue
    if (now === entry.hash) plan.remove.push(path)
    else plan.keepModified.push(path)
  }

  return plan
}
