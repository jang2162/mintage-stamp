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
import type { BlobStore } from './blobs.ts'
import type { Db } from './db.ts'
import * as fontsRepo from './repo/fonts.ts'
import * as jobs from './repo/jobs.ts'
import * as configs from './repo/configs.ts'
import * as outputs from './repo/outputs.ts'
import * as projects from './repo/projects.ts'
import * as sources from './repo/sources.ts'
import * as templates from './repo/templates.ts'

/** presets 는 설정 검증과 전개가 함께 쓰는 레지스트리다 — 한 재조정 안에서 둘이 다른 목록을 보지 않게 한 자리에서 받는다. */
export type ReconcileDeps = { db: Db; blobs: BlobStore; fontHashes: string[]; presets: PresetRegistry }

/** 번들 Pretendard 뒤에 DB 에 등록된 폰트를 붙인다. hashes 는 지문에 들어가는 폰트 해시 목록이다. */
export async function loadFontSet(db: Db, blobs: BlobStore): Promise<{ fonts: FontSet; hashes: string[] }> {
  const faces = await loadBundledFonts()
  for (const row of fontsRepo.list(db)) {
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

/**
 * loadFontSet 의 hashes 와 같은 목록을 폰트를 다시 읽지 않고 만든다(번들 해시는 한 번만 계산).
 * 쓰기 요청마다 재조정하므로 여기서 등록 폰트를 파싱하지 않는다.
 */
export async function currentFontHashes(db: Db): Promise<string[]> {
  return [...(await bundledFonts()).map((f) => f.hash), ...fontsRepo.list(db).map((r) => r.hash)]
}

/**
 * 내장 템플릿에 프로젝트 템플릿을 project/<name> 으로 더한다.
 * 읽지 못한 템플릿은 templates 에서 빼고 errors 에 원인을 남긴다 — 재조정이 그 템플릿을 쓰는 산출물만 원인과 함께 실패시킨다.
 */
export function loadProjectTemplates(
  db: Db,
  blobs: BlobStore,
  project: string,
): { templates: Record<string, TemplateDoc>; errors: Record<string, string> } {
  const all: Record<string, TemplateDoc> = { ...builtinTemplates }
  const errors: Record<string, string> = {}
  for (const t of templates.list(db, project)) {
    const id = `project/${t.name}`
    try {
      all[id] = parseTemplate(JSON.parse(new TextDecoder().decode(blobs.get(t.hash))))
    } catch (e) {
      errors[id] = e instanceof Error ? e.message : String(e)
    }
  }
  return { templates: all, errors }
}

/** 내장 템플릿 + 읽을 수 있는 프로젝트 템플릿. */
export function projectTemplates(db: Db, blobs: BlobStore, project: string): Record<string, TemplateDoc> {
  return loadProjectTemplates(db, blobs, project).templates
}

/** 자리 → 언어 → 최신 판 해시. 공통 판은 DB 에도 '*' 로 저장돼 있다. */
export function sourceIndex(db: Db, project: string): SourceIndex {
  const index: SourceIndex = {}
  for (const s of sources.latest(db, project)) {
    ;(index[s.slot] ??= {})[s.locale] = s.hash
  }
  return index
}

/** 이미 트랜잭션 안이면 그 안에서, 아니면 새 트랜잭션으로 fn 을 돌린다. */
export function inTransaction<T>(db: Db, fn: () => T): T {
  if (db.isTransaction) return fn()
  db.exec('BEGIN')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}

/** 프로젝트 템플릿 이름들. 설정의 project/<name> 참조는 이 안에 있어야 한다. */
export function templateNames(db: Db, project: string): string[] {
  return templates.list(db, project).map((t) => t.name)
}

/** 현재 판의 설정을 다시 전개해 지문이 달라진 산출물만 작업으로 넣는다. */
export function reconcile(deps: ReconcileDeps, project: string): ManifestPushResponse {
  const { db, blobs } = deps
  return inTransaction(db, () => {
    const counts: ManifestPushResponse = { outputs: 0, queued: 0, unchanged: 0, failed: 0, removed: 0 }
    const stored = configs.current(db, project)
    if (!stored) return counts

    const config = parseProjectConfig(JSON.parse(stored.json), deps.presets, { templateNames: templateNames(db, project) })
    const loaded = loadProjectTemplates(db, blobs, project)
    const expanded = expandProject(config, sourceIndex(db, project), {
      presets: deps.presets,
      templates: loaded.templates,
      fontHashes: deps.fontHashes,
    })
    // 읽지 못한 템플릿은 전개가 「알 수 없는 템플릿」으로 적는다. 실제 원인으로 바꿔 쓴다.
    for (const e of expanded) {
      const cause = e.templateId !== null ? loaded.errors[e.templateId] : undefined
      if (cause !== undefined && e.error !== undefined) {
        e.error = e.error.replace(`알 수 없는 템플릿입니다: ${e.templateId}`, `템플릿을 읽을 수 없음: ${e.templateId}: ${cause}`)
      }
    }
    counts.outputs = expanded.length

    const seen = new Set<string>()
    for (const e of expanded) {
      const id = outputKeyId(e.key)
      seen.add(id)
      const prev = outputs.get(db, project, id)
      const row = {
        project,
        id,
        keyJson: canonicalJson(e.key),
        notesJson: JSON.stringify(e.notes),
        expandedJson: JSON.stringify(e),
      }

      if (e.error !== undefined) {
        outputs.upsert(db, { ...row, status: 'failed', fingerprint: '', filesJson: '[]', filesFingerprint: null, error: e.error })
        jobs.supersedeQueued(db, project, id)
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
          (prev.status === 'pending' && jobs.hasActive(db, project, id, e.fingerprint)))
      if (keep) {
        // 작업은 만들지 않되, 지문에 안 드는 전개값(notes 등)은 최신으로 맞춘다.
        if (prev.expandedJson !== row.expandedJson || prev.notesJson !== row.notesJson || prev.keyJson !== row.keyJson) {
          outputs.upsert(db, { ...prev, ...row })
        }
        if (prev.status !== 'pending') counts.unchanged++
        else counts.queued++
        continue
      }
      // 새로 만들어질 때까지 이전 파일은 그것을 만든 지문과 함께 그대로 내려준다.
      outputs.upsert(db, {
        ...row,
        status: 'pending',
        fingerprint: e.fingerprint,
        filesJson: prev?.filesJson ?? '[]',
        filesFingerprint: prev?.filesFingerprint ?? null,
        error: null,
      })
      jobs.supersedeQueued(db, project, id)
      jobs.enqueue(db, project, id, e.fingerprint)
      counts.queued++
    }

    for (const o of outputs.list(db, project)) {
      if (seen.has(o.id)) continue
      outputs.remove(db, project, o.id)
      jobs.supersedeQueued(db, project, o.id)
      counts.removed++
    }
    return counts
  })
}

export type ProjectReconcileResult = { project: string; result: ManifestPushResponse } | { project: string; error: unknown }

/**
 * 모든 프로젝트를 재조정한다(기동 시, 폰트가 바뀌었을 때).
 * 한 프로젝트가 실패해도(저장된 설정을 새 코어가 거부하는 등) 나머지는 계속 돌고, 결과는 프로젝트마다 돌려준다.
 */
export function reconcileAll(deps: ReconcileDeps): ProjectReconcileResult[] {
  return projects.list(deps.db).map((project) => {
    try {
      return { project, result: reconcile(deps, project) }
    } catch (error) {
      return { project, error }
    }
  })
}
