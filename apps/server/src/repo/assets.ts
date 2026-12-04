import type { Db } from '../db.ts'

export type AssetRow = { hash: string; contentType: string; size: number; createdAt: string }

type Raw = { hash: string; content_type: string; size: number; created_at: string }
const map = (r: Raw): AssetRow => ({ hash: r.hash, contentType: r.content_type, size: r.size, createdAt: r.created_at })

/** 이미 있으면 그대로 두고 created: false. */
export function put(db: Db, project: string, a: Omit<AssetRow, 'createdAt'>): { row: AssetRow; created: boolean } {
  const { changes } = db
    .prepare('INSERT OR IGNORE INTO assets (project, hash, content_type, size, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(project, a.hash, a.contentType, a.size, new Date().toISOString())
  return { row: get(db, project, a.hash)!, created: changes > 0 }
}

export function get(db: Db, project: string, hash: string): AssetRow | undefined {
  const r = db.prepare('SELECT * FROM assets WHERE project = ? AND hash = ?').get(project, hash)
  return r ? map(r as Raw) : undefined
}

/** 올린 순서. */
export function list(db: Db, project: string): AssetRow[] {
  return (db.prepare('SELECT * FROM assets WHERE project = ? ORDER BY created_at, hash').all(project) as Raw[]).map(map)
}

export function hashes(db: Db, project: string): Set<string> {
  return new Set((db.prepare('SELECT hash FROM assets WHERE project = ?').all(project) as { hash: string }[]).map((r) => r.hash))
}
