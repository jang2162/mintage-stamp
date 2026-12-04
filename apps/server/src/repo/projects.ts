import type { ProjectDetail, ProjectSummary } from '@mintage/core'
import type { Db } from '../db.ts'

export function ensure(db: Db, slug: string): void {
  db.prepare('INSERT OR IGNORE INTO projects (slug, created_at) VALUES (?, ?)').run(slug, new Date().toISOString())
}

export function exists(db: Db, slug: string): boolean {
  return db.prepare('SELECT 1 FROM projects WHERE slug = ?').get(slug) !== undefined
}

export function list(db: Db): string[] {
  return (db.prepare('SELECT slug FROM projects ORDER BY slug').all() as { slug: string }[]).map((r) => r.slug)
}

/**
 * 그 프로젝트가 쓰는 blob 이면 그 내용 형식을, 아니면 undefined 를 돌려준다.
 * 원본의 모든 판, 산출물 파일(마지막으로 만든 files), 프로젝트 템플릿의 모든 판, 프로젝트 자산을 본다. 템플릿은 JSON 이다.
 */
export function blobContentType(db: Db, project: string, hash: string): string | undefined {
  const row = db
    .prepare(
      `SELECT content_type AS t FROM sources WHERE project = ? AND hash = ?
       UNION ALL
       SELECT json_extract(f.value, '$.contentType') FROM outputs o, json_each(o.files_json) f
         WHERE o.project = ? AND json_extract(f.value, '$.hash') = ?
       UNION ALL
       SELECT 'application/json' FROM template_versions WHERE project = ? AND hash = ?
       UNION ALL
       SELECT content_type FROM assets WHERE project = ? AND hash = ?
       LIMIT 1`,
    )
    .get(project, hash, project, hash, project, hash, project, hash) as { t: string } | undefined
  return row?.t
}

type SummaryRaw = {
  slug: string
  config_version: number | null
  done: number
  pending: number
  failed: number
  source_slots: number
  updated_at: string
}

const SUMMARY = `
  SELECT p.slug,
    (SELECT MAX(version) FROM project_configs WHERE project = p.slug) AS config_version,
    (SELECT COUNT(*) FROM outputs WHERE project = p.slug AND status = 'done') AS done,
    (SELECT COUNT(*) FROM outputs WHERE project = p.slug AND status = 'pending') AS pending,
    (SELECT COUNT(*) FROM outputs WHERE project = p.slug AND status = 'failed') AS failed,
    (SELECT COUNT(DISTINCT slot) FROM sources WHERE project = p.slug) AS source_slots,
    MAX(p.created_at,
      COALESCE((SELECT MAX(created_at) FROM project_configs WHERE project = p.slug), ''),
      COALESCE((SELECT MAX(created_at) FROM sources WHERE project = p.slug), ''),
      COALESCE((SELECT MAX(updated_at) FROM outputs WHERE project = p.slug), '')) AS updated_at
  FROM projects p`

const summary = (r: SummaryRaw): ProjectSummary => ({
  name: r.slug,
  // 프로젝트를 만들 때 판 1 을 함께 만드므로 판이 없는 프로젝트는 없다.
  configVersion: r.config_version ?? 0,
  outputs: { done: r.done, pending: r.pending, failed: r.failed },
  sourceSlots: r.source_slots,
  updatedAt: r.updated_at,
})

/** 모든 프로젝트의 요약, 이름순. 시각은 모두 ISO 문자열이라 문자열 MAX 가 가장 늦은 시각이다. */
export function summaries(db: Db): ProjectSummary[] {
  return (db.prepare(`${SUMMARY} ORDER BY p.slug`).all() as SummaryRaw[]).map(summary)
}

/** 요약과 최근 작업 10개(최신 먼저). 작업의 updatedAt 은 끝난·시작한·넣은 시각 중 가장 나중 단계의 것이다. */
export function detail(db: Db, slug: string): ProjectDetail | undefined {
  const row = db.prepare(`${SUMMARY} WHERE p.slug = ?`).get(slug) as SummaryRaw | undefined
  if (!row) return undefined
  const jobs = db
    .prepare(
      `SELECT output_id, status, error, COALESCE(finished_at, started_at, created_at) AS updated_at
       FROM jobs WHERE project = ? ORDER BY id DESC LIMIT 10`,
    )
    .all(slug) as { output_id: string; status: string; error: string | null; updated_at: string }[]
  return {
    ...summary(row),
    recentJobs: jobs.map((j) => ({ outputId: j.output_id, status: j.status, error: j.error, updatedAt: j.updated_at })),
  }
}

/**
 * 프로젝트와 그 기록(설정 판·원본·산출물·작업·템플릿 판·자산·묶인 토큰)을 지운다. blob 은 다른 프로젝트와 공유될 수 있어 남긴다.
 * tokens.project 가 projects 를 가리키므로 프로젝트 행보다 먼저 지운다. 한 트랜잭션 안에서 부른다.
 */
export function remove(db: Db, slug: string): void {
  for (const table of ['project_configs', 'sources', 'outputs', 'jobs', 'template_versions', 'assets', 'tokens']) {
    db.prepare(`DELETE FROM ${table} WHERE project = ?`).run(slug)
  }
  db.prepare('DELETE FROM projects WHERE slug = ?').run(slug)
}
