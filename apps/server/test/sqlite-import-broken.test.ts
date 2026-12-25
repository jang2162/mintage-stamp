import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { sql } from 'kysely'
import { describe, expect, it } from 'vitest'
import { assertMigrated, migrate } from '../src/pg/migrate.ts'
import { importSqlite } from '../src/sqlite-import/import.ts'
import { editSqlite, snapshot, withoutOrgs } from './fixture-data.ts'
import { expectEmpty, MARKER, ORDER, setup } from './sqlite-rows.ts'

describe('a broken source is refused before anything is written', () => {
  const cases: [string, (dir: string) => void, RegExp][] = [
    [
      'a column missing (database made before 0.1.0)',
      (d) => editSqlite(d, 'ALTER TABLE outputs DROP COLUMN files_fingerprint'),
      /outputs\.files_fingerprint 열이 없습니다/,
    ],
    ['a table missing', (d) => editSqlite(d, 'DROP TABLE assets'), /assets 테이블이 없습니다/],
    ['an unknown column', (d) => editSqlite(d, 'ALTER TABLE projects ADD COLUMN owner TEXT'), /projects\.owner/],
    ['an unknown table', (d) => editSqlite(d, 'CREATE TABLE extra (x TEXT)'), /extra/],
    ['another schema version', (d) => editSqlite(d, 'PRAGMA user_version = 2'), /스키마 버전이 2/],
    [
      'a NUL character',
      (d) => editSqlite(d, `UPDATE tokens SET name = 'a' || char(0) || 'b' WHERE revoked_at IS NULL`),
      /tokens\.name.*NUL/,
    ],
    [
      'bytes that are not UTF-8',
      (d) => editSqlite(d, `UPDATE custom_presets SET json = CAST(x'22ff22' AS TEXT) WHERE name = 'card'`),
      /custom_presets\.json.*깨졌습니다/,
    ],
    [
      'a time in another format',
      (d) => editSqlite(d, `UPDATE jobs SET finished_at = '2026-12-01 10:00:00' WHERE id = 1`),
      /jobs\.finished_at.*시각/,
    ],
    ['text in a number column', (d) => editSqlite(d, `UPDATE sources SET size = 'big'`), /sources\.size.*정수/],
    ['a number too large', (d) => editSqlite(d, 'UPDATE sources SET size = 3000000000'), /sources\.size.*너무 큰/],
    ['a token id that is not a UUID', (d) => editSqlite(d, `UPDATE tokens SET id = 'x' WHERE revoked_at IS NOT NULL`), /tokens\.id.*UUID/],
    [
      'a row of a missing project',
      (d) => editSqlite(d, `UPDATE outputs SET project = 'gone' WHERE project = 'tote'`),
      /outputs에 없는 프로젝트/,
    ],
    ['a job of a missing project', (d) => editSqlite(d, `UPDATE jobs SET project = 'gone' WHERE id = 1`), /jobs에 없는 프로젝트/],
    [
      'a damaged file',
      (d) => {
        const file = join(d, 'mintage.sqlite')
        const bytes = readFileSync(file)
        // 첫 페이지(스키마)는 두고 뒤쪽 페이지들을 뭉갠다.
        bytes.fill(0x5a, 4096 * 4, 4096 * 8)
        writeFileSync(file, bytes)
      },
      /손상/,
    ],
    ['a file that is not a database', (d) => writeFileSync(join(d, 'mintage.sqlite'), 'x'.repeat(8192)), /손상/],
  ]
  it.each(cases)('%s', async (_name, damage, message) => {
    const { dir, pg, pool, log } = await setup()
    damage(dir)
    const before = snapshot(dir)
    await expect(migrate(pg, dir, log)).rejects.toThrow(message)
    await expectEmpty(pool)
    expect(snapshot(dir)).toEqual(before)
    await expect(assertMigrated(pg, dir)).rejects.toThrow()
  })
})

describe('a difference after writing rolls everything back', () => {
  const change: Record<string, string> = {
    projects: `UPDATE projects SET created_at = created_at + interval '1 millisecond' WHERE slug = 'tote0'`,
    sources: `UPDATE sources SET size = size + 1 WHERE project = 'tote'`,
    template_versions: 'UPDATE template_versions SET token_id = NULL',
    assets: `UPDATE assets SET content_type = upper(content_type)`,
    fonts: 'UPDATE fonts SET weight = weight + 1',
    project_configs: `UPDATE project_configs SET json = json || ' '`,
    outputs: `UPDATE outputs SET error = '' WHERE error IS NULL`,
    jobs: 'UPDATE jobs SET attempts = attempts + 1 WHERE id = 1',
    tokens: 'UPDATE tokens SET revoked_at = NULL',
    custom_presets: `DELETE FROM custom_presets WHERE name = 'card'`,
    sessions: `INSERT INTO sessions VALUES ('extra', now(), now())`,
    meta: `INSERT INTO meta VALUES ('extra', 'x')`,
    'sources ': 'UPDATE sources SET seq = 1000 - seq',
  }
  it('covers every table', () => expect(new Set(Object.keys(change).map((t) => t.trim()))).toEqual(new Set(Object.keys(ORDER))))

  it.each(Object.entries(change))('%s', async (table, statement) => {
    const { dir, pg, pool, lines, log } = await setup()
    const before = snapshot(dir)
    let touched = 0n
    const run = importSqlite(pg, dir, log, {
      beforeCompare: async (trx) => void (touched = (await sql.raw(statement).execute(trx)).numAffectedRows ?? 0n),
    })
    await expect(run).rejects.toThrow(new RegExp(`원본과 다릅니다: ${table.trim()}\\.`))
    expect(touched).toBeGreaterThan(0n)
    expect(lines.filter((l) => l.includes('다름'))).toHaveLength(1)
    await expectEmpty(pool)
    expect(withoutOrgs(snapshot(dir))).toEqual(before)
  })
})

it('writing to the original while importing stops the import', async () => {
  const { dir, pg, pool, log } = await setup()
  const run = importSqlite(pg, dir, log, {
    beforeCompare: async () => editSqlite(dir, `UPDATE projects SET created_at = '2030-01-01T00:00:00.000Z'`),
  })
  await expect(run).rejects.toThrow(/원본이 변경됐습니다/)
  await expectEmpty(pool)
  expect(existsSync(join(dir, MARKER))).toBe(false)
})
