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
