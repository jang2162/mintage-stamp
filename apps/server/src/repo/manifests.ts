import type { Db } from '../db.ts'

export function put(db: Db, project: string, json: string): void {
  db.prepare(
    `INSERT INTO manifests (project, json, updated_at) VALUES (?, ?, ?)
     ON CONFLICT (project) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at`,
  ).run(project, json, new Date().toISOString())
}

export function get(db: Db, project: string): { json: string; updatedAt: string } | undefined {
  const r = db.prepare('SELECT json, updated_at FROM manifests WHERE project = ?').get(project) as
    | { json: string; updated_at: string }
    | undefined
  return r ? { json: r.json, updatedAt: r.updated_at } : undefined
}
