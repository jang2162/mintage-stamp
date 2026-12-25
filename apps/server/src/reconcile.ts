import {
  builtinTemplates,
  canonicalJson,
  expandProject,
  FontSet,
  loadBundledFonts,
  outputKeyId,
  parseFontFile,
  parseProjectConfig,
  parseTemplate,
} from '@mintage/core'
import type { ManifestPushResponse, PresetRegistry, SourceIndex, TemplateDoc } from '@mintage/core'
import type { BlobStorage, BlobStore } from './blobs.ts'
import type { Db } from './db.ts'
import * as configs from './repo/configs.ts'
import * as fontsRepo from './repo/fonts.ts'
import type { FontRow } from './repo/fonts.ts'
import * as jobs from './repo/jobs.ts'
import { lockOrg, lockProject } from './repo/locks.ts'
import * as outputs from './repo/outputs.ts'
import { presetRegistry } from './repo/presets.ts'
import * as projects from './repo/projects.ts'
import * as sources from './repo/sources.ts'
import * as templates from './repo/templates.ts'
import { allProjects } from './system.ts'
import type { OrgTx, Tenant } from './tenant.ts'

/** 조직이 나눠 쓰는 입력. presets 는 설정 검증과 전개가 함께 쓴다. `lockOrg` 를 잡은 트랜잭션 안에서 읽어야 저장이 끝날 때까지 바뀌지 않는다. */
export type SharedInputs = { fontHashes: string[]; presets: PresetRegistry }
export type ReconcileDeps = SharedInputs & { blobs: BlobStore }

/** 번들 Pretendard 뒤에 조직이 올린 폰트를 붙인다. hashes 는 지문에 들어가는 폰트 해시 목록이다. */
export async function loadFontSet(uploaded: FontRow[], blobs: BlobStore): Promise<{ fonts: FontSet; hashes: string[] }> {
  const faces = await loadBundledFonts()
  for (const row of uploaded) {
    const face = parseFontFile(row.name, blobs.get(row.hash))
    // 굵기·기울기는 업로드 때 사람이 정한 값을 따른다.
    faces.push({ ...face, weight: row.weight, style: row.style === 'italic' ? 'italic' : 'normal', hash: row.hash })
  }
  return { fonts: new FontSet(faces), hashes: faces.map((f) => f.hash) }
}

export type BundledFont = { name: string; weight: number; style: string; hash: string }

let bundled: Promise<BundledFont[]> | undefined

/** 렌더러에 든 번들 글꼴(Pretendard)의 이름·굵기·기울기·해시. 파일은 한 번만 읽는다. */
export function bundledFonts(): Promise<BundledFont[]> {
  if (!bundled) {
    const p = loadBundledFonts().then((faces) => faces.map((f) => ({ name: f.name, weight: f.weight, style: f.style, hash: f.hash })))
    // 실패한 적재는 남기지 않는다 — 다음 요청이 다시 읽는다.
    p.catch(() => {
      if (bundled === p) bundled = undefined
    })
    bundled = p
  }
  return bundled
}

/** 지금의 프리셋과 폰트 해시. 폰트 해시는 loadFontSet 의 hashes 와 같은 목록을 파일을 다시 읽지 않고 만든 것이다. */
export async function loadShared(t: OrgTx): Promise<SharedInputs> {
  const fontHashes = [...(await bundledFonts()).map((f) => f.hash), ...(await fontsRepo.list(t)).map((r) => r.hash)]
  return { fontHashes, presets: await presetRegistry(t) }
}

/**
 * 내장 템플릿에 프로젝트 템플릿을 project/<name> 으로 더한다.
 * 읽지 못한 템플릿은 templates 에서 빼고 errors 에 원인을 남긴다 — 재조정이 그 템플릿을 쓰는 산출물만 원인과 함께 실패시킨다.
 * 트랜잭션 안에서 파일을 읽는 유일한 자리다. 몇 KB 이고, 저장과 재조정이 한 트랜잭션이어야 한다.
 */
export async function loadProjectTemplates(
  t: OrgTx,
  blobs: BlobStore,
  project: string,
): Promise<{ templates: Record<string, TemplateDoc>; errors: Record<string, string> }> {
  const all: Record<string, TemplateDoc> = { ...builtinTemplates }
  const errors: Record<string, string> = {}
  for (const row of await templates.list(t, project)) {
    const id = `project/${row.name}`
    try {
      all[id] = parseTemplate(JSON.parse(new TextDecoder().decode(blobs.get(row.hash))))
    } catch (e) {
      errors[id] = e instanceof Error ? e.message : String(e)
    }
  }
  return { templates: all, errors }
}

/** 내장 템플릿 + 읽을 수 있는 프로젝트 템플릿. */
export async function projectTemplates(t: OrgTx, blobs: BlobStore, project: string): Promise<Record<string, TemplateDoc>> {
  return (await loadProjectTemplates(t, blobs, project)).templates
}

/** 자리 → 언어 → 최신 판 해시. 공통 판은 DB 에도 '*' 로 저장돼 있다. */
export async function sourceIndex(t: OrgTx, project: string): Promise<SourceIndex> {
  const index: SourceIndex = {}
  for (const s of await sources.latest(t, project)) {
    ;(index[s.slot] ??= {})[s.locale] = s.hash
  }
  return index
}

/** 프로젝트 템플릿 이름들. 설정의 project/<name> 참조는 이 안에 있어야 한다. */
export async function templateNames(t: OrgTx, project: string): Promise<string[]> {
  return (await templates.list(t, project)).map((row) => row.name)
}

/**
 * 프로젝트를 고치는 트랜잭션. 조직과 프로젝트를 잠근 뒤 work 를 부른다. 프로젝트가 없으면 부르지 않고 undefined 를 돌려준다.
 * work 가 던지면 아무것도 바뀌지 않는다.
 */
export function writeProject<T>(tenant: Tenant, project: string, work: (t: OrgTx) => Promise<T>): Promise<T | undefined> {
  return tenant.run(async (t) => {
    await lockOrg(t, 'shared')
    return (await lockProject(t, project)) ? work(t) : undefined
  })
}

/** 현재 판의 설정을 다시 전개해 지문이 달라진 산출물만 작업으로 넣는다. `writeProject` 안에서 부른다. */
export async function reconcile(t: OrgTx, deps: ReconcileDeps, project: string): Promise<ManifestPushResponse> {
  const { blobs } = deps
  const counts: ManifestPushResponse = { outputs: 0, queued: 0, unchanged: 0, failed: 0, removed: 0 }
  const stored = await configs.current(t, project)
  if (!stored) return counts

  const config = parseProjectConfig(JSON.parse(stored.json), deps.presets, { templateNames: await templateNames(t, project) })
  const loaded = await loadProjectTemplates(t, blobs, project)
  const expanded = expandProject(config, await sourceIndex(t, project), {
    presets: deps.presets,
    templates: loaded.templates,
    fontHashes: deps.fontHashes,
  })
  // 읽지 못한 템플릿은 전개가 「알 수 없는 템플릿」으로 적는다. 실제 원인으로 바꿔 쓴다.
  for (const e of expanded) {
    const cause = e.templateId !== null ? loaded.errors[e.templateId] : undefined
    if (cause !== undefined && e.error !== undefined) {
      e.error = e.error.replace(`알 수 없는 템플릿입니다: ${e.templateId}`, `템플릿을 읽을 수 없습니다: ${e.templateId}: ${cause}`)
    }
  }
  counts.outputs = expanded.length

  const before = new Map((await outputs.list(t, project)).map((o) => [o.id, o]))
  const seen = new Set<string>()
  for (const e of expanded) {
    const id = outputKeyId(e.key)
    seen.add(id)
    const prev = before.get(id)
    const row = {
      project,
      id,
      keyJson: canonicalJson(e.key),
      notesJson: JSON.stringify(e.notes),
      expandedJson: JSON.stringify(e),
    }

    if (e.error !== undefined) {
      await outputs.upsert(t, { ...row, status: 'failed', fingerprint: '', filesJson: '[]', filesFingerprint: null, error: e.error })
      await jobs.supersedeQueued(t, project, id)
      counts.failed++
      continue
    }
    const keep =
      prev !== undefined &&
      prev.fingerprint === e.fingerprint &&
      // 생성 실패(failed 인데 지문이 있음)는 입력이 같으면 다시 돌려도 같으므로 재시도하지 않는다.
      // 전개 오류로 failed 인 행은 지문이 '' 라 여기 걸리지 않는다.
      (prev.status === 'done' ||
        prev.status === 'failed' ||
        (prev.status === 'pending' && (await jobs.hasActive(t, project, id, e.fingerprint))))
    if (keep) {
      // 작업은 만들지 않되, 지문에 안 드는 전개값(notes 등)은 최신으로 맞춘다.
      if (prev.expandedJson !== row.expandedJson || prev.notesJson !== row.notesJson || prev.keyJson !== row.keyJson) {
        await outputs.upsert(t, { ...prev, ...row })
      }
      if (prev.status !== 'pending') counts.unchanged++
      else counts.queued++
      continue
    }
    // 새로 만들어질 때까지 이전 파일은 그것을 만든 지문과 함께 그대로 내려준다.
    await outputs.upsert(t, {
      ...row,
      status: 'pending',
      fingerprint: e.fingerprint,
      filesJson: prev?.filesJson ?? '[]',
      filesFingerprint: prev?.filesFingerprint ?? null,
      error: null,
    })
    await jobs.supersedeQueued(t, project, id)
    await jobs.enqueue(t, project, id, e.fingerprint)
    counts.queued++
  }

  for (const id of before.keys()) {
    if (seen.has(id)) continue
    await outputs.remove(t, project, id)
    await jobs.supersedeQueued(t, project, id)
    counts.removed++
  }
  return counts
}

export type ProjectReconcileResult = { project: string; result: ManifestPushResponse } | { project: string; error: unknown }

async function reconcileOne(tenant: Tenant, blobs: BlobStore, project: string): Promise<ProjectReconcileResult | undefined> {
  try {
    const result = await writeProject(tenant, project, async (t) => reconcile(t, { blobs, ...(await loadShared(t)) }, project))
    // 목록을 읽은 뒤에 지워진 프로젝트다.
    return result && { project, result }
  } catch (error) {
    return { project, error }
  }
}

/**
 * 조직의 모든 프로젝트를 재조정한다(폰트가 바뀌었을 때).
 * 프로젝트마다 트랜잭션이 따로다. 한 프로젝트가 실패해도(저장된 설정을 새 코어가 거부하는 등) 나머지는 계속 돌고, 결과는 프로젝트마다 돌려준다.
 */
export async function reconcileOrg(tenant: Tenant, blobs: BlobStore): Promise<ProjectReconcileResult[]> {
  const results: ProjectReconcileResult[] = []
  for (const project of await tenant.run((t) => projects.list(t))) {
    const r = await reconcileOne(tenant, blobs, project)
    if (r) results.push(r)
  }
  return results
}

/** 모든 조직의 모든 프로젝트를 재조정한다(기동 시). 규칙은 `reconcileOrg` 와 같다. */
export async function reconcileAll(db: Db, blobs: BlobStorage): Promise<ProjectReconcileResult[]> {
  const results: ProjectReconcileResult[] = []
  for (const { orgId, project } of await allProjects(db.pg, db.mode)) {
    const r = await reconcileOne(db.tenant(orgId), blobs.forOrg(orgId), project)
    if (r) results.push(r)
  }
  return results
}
