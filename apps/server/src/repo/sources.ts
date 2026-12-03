import type { Db } from '../db.ts'

export type SourceRow = {
  project: string
  slot: string
  /** 언어 코드. 공통 판은 '*' */
  locale: string
  version: number
  hash: string
  contentType: string
  /** 바이트 수. */
  size: number
  createdAt: string
}

type Raw = {
  project: string
  slot: string
  locale: string
  version: number
  hash: string
  content_type: string
  size: number
  created_at: string
}

const map = (r: Raw): SourceRow => ({
  project: r.project,
  slot: r.slot,
  locale: r.locale,
  version: r.version,
  hash: r.hash,
  contentType: r.content_type,
  size: r.size,
  createdAt: r.created_at,
})

/** 같은 (slot, locale) 의 다음 판 번호로 넣고 그 행을 돌려준다. */
export function put(
  db: Db,
  s: { project: string; slot: string; locale: string; hash: string; contentType: string; size: number },
): SourceRow {
  const row = db
    .prepare(
      `INSERT INTO sources (project, slot, locale, version, hash, content_type, size, created_at)
       VALUES (?, ?, ?, (SELECT COALESCE(MAX(version), 0) + 1 FROM sources WHERE project = ? AND slot = ? AND locale = ?), ?, ?, ?, ?)
       RETURNING *`,
    )
    .get(s.project, s.slot, s.locale, s.project, s.slot, s.locale, s.hash, s.contentType, s.size, new Date().toISOString())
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

/** 그 자리의 모든 언어·판. 최신 먼저(같은 시각이면 나중에 넣은 것 먼저). */
export function versions(db: Db, project: string, slot: string): SourceRow[] {
  const rows = db
    .prepare('SELECT * FROM sources WHERE project = ? AND slot = ? ORDER BY created_at DESC, rowid DESC')
    .all(project, slot) as Raw[]
  return rows.map(map)
}

/** 그 자리의 모든 언어·판을 지우고 지운 행 수를 돌려준다. */
export function removeSlot(db: Db, project: string, slot: string): number {
  return Number(db.prepare('DELETE FROM sources WHERE project = ? AND slot = ?').run(project, slot).changes)
}
