import type { Db } from '../db.ts'

export type TemplateRow = { project: string; name: string; hash: string; updatedAt: string }

type Raw = { project: string; name: string; hash: string; updated_at: string }
const map = (r: Raw): TemplateRow => ({ project: r.project, name: r.name, hash: r.hash, updatedAt: r.updated_at })

export function put(db: Db, project: string, name: string, hash: string): void {
  db.prepare(
    `INSERT INTO templates (project, name, hash, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (project, name) DO UPDATE SET hash = excluded.hash, updated_at = excluded.updated_at`,
  ).run(project, name, hash, new Date().toISOString())
}

export function get(db: Db, project: string, name: string): TemplateRow | undefined {
  const r = db.prepare('SELECT * FROM templates WHERE project = ? AND name = ?').get(project, name)
  return r ? map(r as Raw) : undefined
}

export function list(db: Db, project: string): TemplateRow[] {
  return (db.prepare('SELECT * FROM templates WHERE project = ? ORDER BY name').all(project) as Raw[]).map(map)
}
