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
 * 원본의 모든 판, 산출물 파일(마지막으로 만든 files), 프로젝트 템플릿을 본다. 템플릿은 JSON 이다.
 */
export function blobContentType(db: Db, project: string, hash: string): string | undefined {
  const row = db
    .prepare(
      `SELECT content_type AS t FROM sources WHERE project = ? AND hash = ?
       UNION ALL
       SELECT json_extract(f.value, '$.contentType') FROM outputs o, json_each(o.files_json) f
         WHERE o.project = ? AND json_extract(f.value, '$.hash') = ?
       UNION ALL
       SELECT 'application/json' FROM templates WHERE project = ? AND hash = ?
       LIMIT 1`,
    )
    .get(project, hash, project, hash, project, hash) as { t: string } | undefined
  return row?.t
}
