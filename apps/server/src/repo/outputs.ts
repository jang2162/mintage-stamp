import type { Db } from '../db.ts'

export type OutputRow = {
  project: string
  id: string
  keyJson: string
  status: string
  fingerprint: string
  filesJson: string
  /** files_json 을 만든 지문. 아직 만든 적이 없으면 null. */
  filesFingerprint: string | null
  notesJson: string
  error: string | null
  expandedJson: string
  updatedAt: string
}

type Raw = {
  project: string
  id: string
  key_json: string
  status: string
  fingerprint: string
  files_json: string
  files_fingerprint: string | null
  notes_json: string
  error: string | null
  expanded_json: string
  updated_at: string
}

const map = (r: Raw): OutputRow => ({
  project: r.project,
  id: r.id,
  keyJson: r.key_json,
  status: r.status,
  fingerprint: r.fingerprint,
  filesJson: r.files_json,
  filesFingerprint: r.files_fingerprint,
  notesJson: r.notes_json,
  error: r.error,
  expandedJson: r.expanded_json,
  updatedAt: r.updated_at,
})

export function upsert(db: Db, o: Omit<OutputRow, 'updatedAt'>): void {
  db.prepare(
    `INSERT INTO outputs (project, id, key_json, status, fingerprint, files_json, files_fingerprint, notes_json, error, expanded_json, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (project, id) DO UPDATE SET
       key_json = excluded.key_json, status = excluded.status, fingerprint = excluded.fingerprint,
       files_json = excluded.files_json, files_fingerprint = excluded.files_fingerprint, notes_json = excluded.notes_json, error = excluded.error,
       expanded_json = excluded.expanded_json, updated_at = excluded.updated_at`,
  ).run(
    o.project,
    o.id,
    o.keyJson,
    o.status,
    o.fingerprint,
    o.filesJson,
    o.filesFingerprint,
    o.notesJson,
    o.error,
    o.expandedJson,
    new Date().toISOString(),
  )
}

export function get(db: Db, project: string, id: string): OutputRow | undefined {
  const r = db.prepare('SELECT * FROM outputs WHERE project = ? AND id = ?').get(project, id)
  return r ? map(r as Raw) : undefined
}

export function list(db: Db, project: string): OutputRow[] {
  return (db.prepare('SELECT * FROM outputs WHERE project = ? ORDER BY id').all(project) as Raw[]).map(map)
}

export function remove(db: Db, project: string, id: string): void {
  db.prepare('DELETE FROM outputs WHERE project = ? AND id = ?').run(project, id)
}
