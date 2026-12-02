import type { Db } from '../db.ts'

export type SourceRow = {
  project: string
  slot: string
  /** 언어 코드. 공통 판은 '*' */
  locale: string
  version: number
  hash: string
  contentType: string
  createdAt: string
}

type Raw = {
  project: string
  slot: string
  locale: string
  version: number
  hash: string
  content_type: string
  created_at: string
}

const map = (r: Raw): SourceRow => ({
  project: r.project,
  slot: r.slot,
  locale: r.locale,
  version: r.version,
  hash: r.hash,
  contentType: r.content_type,
  createdAt: r.created_at,
})

/** 같은 (slot, locale) 의 다음 판 번호로 넣고 그 행을 돌려준다. */
export function put(db: Db, s: { project: string; slot: string; locale: string; hash: string; contentType: string }): SourceRow {
  const row = db
    .prepare(
      `INSERT INTO sources (project, slot, locale, version, hash, content_type, created_at)
       VALUES (?, ?, ?, (SELECT COALESCE(MAX(version), 0) + 1 FROM sources WHERE project = ? AND slot = ? AND locale = ?), ?, ?, ?)
       RETURNING *`,
    )
    .get(s.project, s.slot, s.locale, s.project, s.slot, s.locale, s.hash, s.contentType, new Date().toISOString())
  return map(row as Raw)
}

/** 슬롯·로케일마다 가장 큰 version 한 행. */
export function latest(db: Db, project: string): SourceRow[] {
  const rows = db
    .prepare(
      `SELECT s.* FROM sources s
       WHERE s.project = ? AND s.version = (
         SELECT MAX(version) FROM sources WHERE project = s.project AND slot = s.slot AND locale = s.locale)
       ORDER BY s.slot, s.locale`,
    )
    .all(project) as Raw[]
  return rows.map(map)
}
