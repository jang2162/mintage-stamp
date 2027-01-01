import { DEFAULT_ORG_ID } from '@sillplate/config'
import type pg from 'pg'
import { expect } from 'vitest'
import { fixtureDir, readSqlite } from './fixture-data.ts'
import { ownerPg, superPool, testDb } from './pg.ts'
import type { Mode } from './pg.ts'

export const MARKER = 'sqlite-import.json'

/** 옮기는 코드와 상관없이 적은 목록이다. 코드가 테이블이나 열을 빠뜨리면 여기서 드러난다. */
export const ORDER: Record<string, string> = {
  projects: 'slug',
  sources: 'project, slot, locale, version',
  template_versions: 'project, name, version',
  assets: 'project, hash',
  fonts: 'name, weight, style',
  project_configs: 'project, version',
  outputs: 'project, id',
  jobs: 'id',
  tokens: 'id',
  custom_presets: 'name',
  sessions: 'id_hash',
  meta: 'key',
}

export type Rows = Record<string, Record<string, unknown>[]>

export const sqliteRows = (dir: string): Rows =>
  readSqlite(dir, (db) => {
    const tables = db.prepare(`SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`).all() as {
      name: string
    }[]
    expect(tables.map((t) => t.name).sort()).toEqual(Object.keys(ORDER).sort())
    return Object.fromEntries(
      Object.entries(ORDER).map(([t, order]) => [
        t,
        db
          .prepare(`SELECT * FROM ${t} ORDER BY ${order}`)
          .all()
          .map((r) => ({ ...r })),
      ]),
    )
  })

/** PostgreSQL 의 줄을 SQLite 가 주던 모양으로 바꾼다. */
export async function pgRows(pool: pg.Pool): Promise<Rows> {
  const out: Rows = {}
  for (const [table, order] of Object.entries(ORDER)) {
    const { rows } = await pool.query<Record<string, unknown>>(`SELECT * FROM public.${table} ORDER BY ${order}`)
    // `migrate` 가 가져온 뒤에 관리자 토큰을 옮기며 더한 줄이다. `login.test.ts` 가 본다.
    const imported = table === 'meta' ? rows.filter((r) => !String(r.key).startsWith('previous_admin_token.')) : rows
    out[table] = imported.map(({ org_id, seq, ...row }) => {
      if (table !== 'sessions' && table !== 'meta') expect(org_id).toBe(DEFAULT_ORG_ID)
      if (table === 'sources') expect(seq).toBeDefined()
      return Object.fromEntries(
        Object.entries(row).map(([k, v]) => [k, v instanceof Date ? v.toISOString() : table === 'jobs' && k === 'id' ? Number(v) : v]),
      )
    })
  }
  return out
}

/** 옮기기가 실패한 뒤의 PostgreSQL. 기록까지 13개 테이블이 모두 비어야 한다. */
export async function expectEmpty(pool: pg.Pool): Promise<void> {
  const counts: Record<string, number> = {}
  for (const table of [...Object.keys(ORDER), 'sqlite_import']) {
    counts[table] = (await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM public.${table}`)).rows[0]!.n
  }
  expect(counts).toEqual(Object.fromEntries([...Object.keys(ORDER), 'sqlite_import'].map((t) => [t, 0])))
}

export async function setup(variant: 'clean' | 'killed' = 'clean', mode: Mode = 'roles') {
  const db = await testDb(mode)
  const dir = fixtureDir(variant)
  const lines: string[] = []
  return { db, dir, pg: ownerPg(db, dir), pool: superPool(db), lines, log: (l: string) => void lines.push(l) }
}
