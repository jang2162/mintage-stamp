import type { TemplateVersionInfo } from '@mintage/core'
import type { Db } from '../db.ts'

/** 템플릿의 한 판. updatedAt 은 그 판을 만든 시각이다. */
export type TemplateRow = { project: string; name: string; version: number; hash: string; updatedAt: string }

type Raw = { project: string; name: string; version: number; hash: string; created_at: string }
const map = (r: Raw): TemplateRow => ({ project: r.project, name: r.name, version: r.version, hash: r.hash, updatedAt: r.created_at })

/** 다음 판으로 저장하고 그 판 번호를 돌려준다. 판 확인과 함께 한 트랜잭션 안에서 부른다. */
export function put(db: Db, project: string, name: string, hash: string, tokenId: string | null = null): number {
  const r = db
    .prepare(
      `INSERT INTO template_versions (project, name, version, hash, created_at, token_id)
       SELECT ?, ?, COALESCE(MAX(version), 0) + 1, ?, ?, ? FROM template_versions WHERE project = ? AND name = ?
       RETURNING version`,
    )
    .get(project, name, hash, new Date().toISOString(), tokenId, project, name) as { version: number }
  return r.version
}

/** 현재(최신) 판. */
export function get(db: Db, project: string, name: string): TemplateRow | undefined {
  const r = db.prepare('SELECT * FROM template_versions WHERE project = ? AND name = ? ORDER BY version DESC LIMIT 1').get(project, name)
  return r ? map(r as Raw) : undefined
}

export function getVersion(db: Db, project: string, name: string, version: number): TemplateRow | undefined {
  const r = db.prepare('SELECT * FROM template_versions WHERE project = ? AND name = ? AND version = ?').get(project, name, version)
  return r ? map(r as Raw) : undefined
}

/** 템플릿마다 현재 판, 이름순. */
export function list(db: Db, project: string): TemplateRow[] {
  const rows = db
    .prepare(
      `SELECT t.* FROM template_versions t
       WHERE t.project = ? AND t.version = (SELECT MAX(version) FROM template_versions WHERE project = t.project AND name = t.name)
       ORDER BY t.name`,
    )
    .all(project) as Raw[]
  return rows.map(map)
}

/** 최신 판 먼저. 폐기된 토큰도 이름은 남는다. */
export function versions(db: Db, project: string, name: string): TemplateVersionInfo[] {
  const rows = db
    .prepare(
      `SELECT v.version, v.created_at, t.name AS token_name
       FROM template_versions v LEFT JOIN tokens t ON t.id = v.token_id
       WHERE v.project = ? AND v.name = ? ORDER BY v.version DESC`,
    )
    .all(project, name) as { version: number; created_at: string; token_name: string | null }[]
  return rows.map((r) => ({ version: r.version, createdAt: r.created_at, tokenName: r.token_name }))
}

/** 그 이름의 판을 모두 지운다. */
export function remove(db: Db, project: string, name: string): void {
  db.prepare('DELETE FROM template_versions WHERE project = ? AND name = ?').run(project, name)
}
