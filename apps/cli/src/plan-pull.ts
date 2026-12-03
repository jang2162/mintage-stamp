import { resolveOutputPath, type OutputAxes, type OutputInfo, type RepoConfig } from '@mintage/core/light'
import type { LockFile } from './lock.ts'

export type PullDownload = { path: string; hash: string; outputId: string; filesFingerprint: string }

export type PullPlan = {
  /** 이번에 받을 대상 전부(경로를 푼 결과). download·keep·keepModified 의 잠금 항목을 여기서 찾는다. */
  targets: PullDownload[]
  download: PullDownload[]
  /** 디스크가 이미 서버와 같다. */
  keep: string[]
  /** download 중 디스크의 내용이 잠금과 달라(손댔거나 잠금 밖의 파일) 덮게 되는 것. */
  overwriteModified: string[]
  remove: string[]
  /** 손댄 파일이라 덮지도 지우지도 않는 것. */
  keepModified: string[]
  /** 경로를 풀지 못한 프로필(서버에 없음·자리표시자 부족)의 잠금 항목. 지우지도 갱신하지도 않고 잠금에 둔다. */
  keepLocked: string[]
  /** 프로필 오류의 path 는 `outputs.<프로필>` 이다. */
  errors: { path: string; message: string }[]
  /** 서버에서 생성이 실패한 산출물 중 이 레포가 받는 프로필의 것. */
  failedOutputs: { id: string; error: string | null }[]
}

/** outputKeyId 의 첫 칸이 프로필 이름이다(프로필 이름에는 / 가 없다). */
export const profileOf = (outputId: string): string => outputId.split('/')[0]!

/** 프로필별로 산출물을 묶는다. 순서는 서버가 준 차례다. */
function byProfile(outputs: OutputInfo[]): Map<string, OutputInfo[]> {
  const groups = new Map<string, OutputInfo[]>()
  for (const o of outputs) {
    const list = groups.get(o.key.profile) ?? []
    list.push(o)
    groups.set(o.key.profile, list)
  }
  return groups
}

/** 같은 프로필의 산출물들이 각 축으로 값이 둘 이상인지. */
function axesOf(outs: OutputInfo[]): OutputAxes {
  const many = (pick: (o: OutputInfo) => string | null) => new Set(outs.map(pick)).size > 1
  return { locale: many((o) => o.key.locale), device: many((o) => o.key.device), shot: many((o) => o.key.shot) }
}

/**
 * 서버 산출물·레포 설정·잠금·디스크를 비교해 pull 이 할 일을 정한다. 순수 함수다.
 * repo.outputs 에 적은 프로필만 받는다. disk 는 레포 기준 경로의 sha256 을, 파일이 없으면 null 을 돌려준다. 던지면 그 경로는 errors 로 간다.
 */
export function planPull(outputs: OutputInfo[], repo: RepoConfig, lock: LockFile | null, disk: (rel: string) => string | null): PullPlan {
  const plan: PullPlan = {
    targets: [],
    download: [],
    keep: [],
    overwriteModified: [],
    remove: [],
    keepModified: [],
    keepLocked: [],
    errors: [],
    failedOutputs: [],
  }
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

  const groups = byProfile(outputs)
  // 경로를 풀지 못한 프로필. 그 프로필의 잠금 항목은 지우지도 갱신하지도 않는다.
  const broken = new Set<string>()
  const targets = new Map<string, PullDownload>()
  const conflicts = new Map<string, string[]>()
  for (const [profile, pattern] of Object.entries(repo.outputs)) {
    const outs = groups.get(profile)
    if (!outs) {
      plan.errors.push({ path: `outputs.${profile}`, message: `unknown profile ${profile}` })
      broken.add(profile)
      continue
    }
    for (const o of outs) if (o.status === 'failed') plan.failedOutputs.push({ id: o.id, error: o.error })
    const axes = axesOf(outs)
    // 한 파일이라도 풀리지 않으면 그 프로필은 통째로 받지 않는다 — 일부만 받으면 나머지가 지워진다.
    const resolved: PullDownload[] = []
    let failure: string | null = null
    for (const o of outs) {
      // pending·failed 산출물의 files 도 대상이다 — 마지막으로 성공한 결과다.
      if (o.filesFingerprint === null) continue
      for (const f of o.files) {
        const r = resolveOutputPath(pattern, f, o, axes)
        if ('error' in r) {
          failure ??= r.error
          continue
        }
        resolved.push({ path: r.path, hash: f.hash, outputId: o.id, filesFingerprint: o.filesFingerprint })
      }
    }
    if (failure !== null) {
      plan.errors.push({ path: `outputs.${profile}`, message: failure })
      broken.add(profile)
      continue
    }
    for (const t of resolved) {
      const prev = targets.get(t.path)
      if (prev || conflicts.has(t.path)) {
        const owners = conflicts.get(t.path) ?? [prev!.outputId]
        owners.push(t.outputId)
        conflicts.set(t.path, owners)
        targets.delete(t.path)
        continue
      }
      targets.set(t.path, t)
    }
  }
  for (const [path, owners] of conflicts) plan.errors.push({ path, message: `produced by both ${owners.join(' and ')}` })
  plan.targets = [...targets.values()]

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
    if (broken.has(profileOf(entry.outputId))) {
      plan.keepLocked.push(path)
      continue
    }
    const now = read(path)
    if (now === undefined) continue
    // 이미 없는 파일은 잠금에서만 빠진다.
    if (now === null) continue
    if (now === entry.hash) plan.remove.push(path)
    else plan.keepModified.push(path)
  }

  return plan
}
