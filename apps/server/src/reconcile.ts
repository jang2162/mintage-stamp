import {
  builtinPresets,
  builtinTemplates,
  canonicalJson,
  expandManifest,
  FontSet,
  loadBundledFonts,
  outputKeyId,
  parseFontFile,
  parseManifest,
  parseTemplate,
} from '@mintage/core'
import type { ManifestPushResponse, SourceIndex, TemplateDoc } from '@mintage/core'
import type { BlobStore } from './blobs.ts'
import type { Db } from './db.ts'
import * as fontsRepo from './repo/fonts.ts'
import * as jobs from './repo/jobs.ts'
import * as manifests from './repo/manifests.ts'
import * as outputs from './repo/outputs.ts'
import * as projects from './repo/projects.ts'
import * as sources from './repo/sources.ts'
import * as templates from './repo/templates.ts'

export type ReconcileDeps = { db: Db; blobs: BlobStore; fontHashes: string[] }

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

/** 내장 템플릿에 프로젝트 템플릿을 project/<name> 으로 더한다. */
export function projectTemplates(db: Db, blobs: BlobStore, project: string): Record<string, TemplateDoc> {
  const all: Record<string, TemplateDoc> = { ...builtinTemplates }
  for (const t of templates.list(db, project)) {
    // 업로드 때 검사를 마친 문서다. 그래도 읽을 수 없으면 빼 두어 전개가 「알 수 없는 템플릿」으로 그 산출물만 실패시키게 한다.
    try {
      all[`project/${t.name}`] = parseTemplate(JSON.parse(new TextDecoder().decode(blobs.get(t.hash))))
    } catch {}
  }
  return all
}

/** 자리 → 언어 → 최신 판 해시. 공통 판은 DB 에도 '*' 로 저장돼 있다. */
export function sourceIndex(db: Db, project: string): SourceIndex {
  const index: SourceIndex = {}
  for (const s of sources.latest(db, project)) {
    ;(index[s.slot] ??= {})[s.locale] = s.hash
  }
  return index
}

function inTransaction<T>(db: Db, fn: () => T): T {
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

/** 매니페스트를 다시 전개해 지문이 달라진 산출물만 작업으로 넣는다. */
export function reconcile(deps: ReconcileDeps, project: string): ManifestPushResponse {
  const { db, blobs } = deps
  return inTransaction(db, () => {
    const counts: ManifestPushResponse = { outputs: 0, queued: 0, unchanged: 0, failed: 0, removed: 0 }
    const stored = manifests.get(db, project)
    if (!stored) return counts

    const manifest = parseManifest(JSON.parse(stored.json), builtinPresets)
    const expanded = expandManifest(manifest, sourceIndex(db, project), {
      presets: builtinPresets,
      templates: projectTemplates(db, blobs, project),
      fontHashes: deps.fontHashes,
    })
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
        outputs.upsert(db, { ...row, status: 'failed', fingerprint: '', filesJson: '[]', error: e.error })
        jobs.supersedeQueued(db, project, id)
        counts.failed++
        continue
      }
      if (prev?.status === 'done' && prev.fingerprint === e.fingerprint) {
        counts.unchanged++
        continue
      }
      if (prev?.status === 'pending' && prev.fingerprint === e.fingerprint && jobs.hasActive(db, project, id, e.fingerprint)) {
        counts.queued++
        continue
      }
      // 새로 만들어질 때까지 이전 파일은 그대로 내려준다.
      outputs.upsert(db, { ...row, status: 'pending', fingerprint: e.fingerprint, filesJson: prev?.filesJson ?? '[]', error: null })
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
 * 한 프로젝트가 실패해도(저장된 매니페스트를 새 코어가 거부하는 등) 나머지는 계속 돌고, 결과는 프로젝트마다 돌려준다.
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
