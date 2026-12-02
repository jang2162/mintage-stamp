import type { Db } from '../db.ts'

export type FontRow = { name: string; weight: number; style: string; hash: string }

export function put(db: Db, f: FontRow): void {
  db.prepare(
    `INSERT INTO fonts (name, weight, style, hash) VALUES (?, ?, ?, ?)
     ON CONFLICT (name, weight, style) DO UPDATE SET hash = excluded.hash`,
  ).run(f.name, f.weight, f.style, f.hash)
}

export function list(db: Db): FontRow[] {
  return db.prepare('SELECT name, weight, style, hash FROM fonts ORDER BY name, weight, style').all() as FontRow[]
}
