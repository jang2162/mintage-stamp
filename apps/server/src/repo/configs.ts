import type { ConfigVersionInfo } from '@mintage/core'
import type { Db } from '../db.ts'

export type StoredConfig = { version: number; json: string }

/** 최신 판. 판이 하나도 없으면 null. */
export function current(db: Db, project: string): StoredConfig | null {
  const r = db.prepare('SELECT version, json FROM project_configs WHERE project = ? ORDER BY version DESC LIMIT 1').get(project) as
    | StoredConfig
    | undefined
  return r ?? null
}

export function get(db: Db, project: string, version: number): StoredConfig | null {
  const r = db.prepare('SELECT version, json FROM project_configs WHERE project = ? AND version = ?').get(project, version) as
    | StoredConfig
    | undefined
  return r ?? null
}

/** 다음 판으로 저장하고 그 판 번호를 돌려준다. 판 확인과 함께 한 트랜잭션 안에서 부른다. */
export function insert(db: Db, project: string, json: string, tokenId: string | null): number {
  const r = db
    .prepare(
      `INSERT INTO project_configs (project, version, json, created_at, token_id)
       SELECT ?, COALESCE(MAX(version), 0) + 1, ?, ?, ? FROM project_configs WHERE project = ?
       RETURNING version`,
    )
    .get(project, json, new Date().toISOString(), tokenId, project) as { version: number }
  return r.version
}

/** 최신 판 먼저. 폐기된 토큰도 이름은 남는다. */
export function list(db: Db, project: string): ConfigVersionInfo[] {
  const rows = db
    .prepare(
      `SELECT c.version, c.created_at, t.name AS token_name
       FROM project_configs c LEFT JOIN tokens t ON t.id = c.token_id
       WHERE c.project = ? ORDER BY c.version DESC`,
    )
    .all(project) as { version: number; created_at: string; token_name: string | null }[]
  return rows.map((r) => ({ version: r.version, createdAt: r.created_at, tokenName: r.token_name }))
}
