import { existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_ORG_ID } from '@sillplate/config'
import { sql } from 'kysely'
import { describe, expect, it } from 'vitest'
import { assertMigrated, migrate } from '../src/pg/migrate.ts'
import { compareWithSource, importSqlite, importState } from '../src/sqlite-import/import.ts'
import { editSqlite, readSqlite, snapshot, withoutOrgs } from './fixture-data.ts'
import { appPg, MODES, ownerPg, superPool, testDb } from './pg.ts'
import { expectEmpty, MARKER, ORDER, pgRows, setup, sqliteRows } from './sqlite-rows.ts'

describe.each(MODES)('sqlite import (%s)', (mode) => {
  it.each(['clean', 'killed'] as const)('moves every row of the %s 0.1.0 database and leaves the original alone', async (variant) => {
    const { dir, pg, pool, lines, log } = await setup(variant, mode)
    const before = snapshot(dir)
    const expected = sqliteRows(dir)
    for (const [table, rows] of Object.entries(expected)) expect(rows.length, table).toBeGreaterThan(0)

    await expect(assertMigrated(pg, dir)).rejects.toThrow(/mintage-server migrate/)
    await migrate(pg, dir, log)
    await assertMigrated(pg, dir)

    expect(await pgRows(pool)).toEqual(expected)
    const { [MARKER]: marker, ...after } = withoutOrgs(snapshot(dir))
    expect(marker).toBeDefined()
    expect(after).toEqual(before)
    expect(lines.filter((l) => l.endsWith('일치'))).toHaveLength(12)
    expect((await compareWithSource(pg, dir)).every((r) => r.same)).toBe(true)

    // 다시 돌려도 아무것도 하지 않는다.
    await migrate(pg, dir, log)
    expect(await pgRows(pool)).toEqual(expected)
  })
})

it('keeps the upload order of sources saved at the same time', async () => {
  const { dir, pg, pool, log } = await setup()
  await migrate(pg, dir, log)
  const query = (rowid: string) =>
    `SELECT locale, version FROM sources WHERE project = 'tote-notes' AND slot = 'logo' ORDER BY created_at DESC, ${rowid} DESC`
  const expected = readSqlite(dir, (db) =>
    db
      .prepare(query('rowid'))
      .all()
      .map((r) => ({ ...r })),
  )
  expect(expected).toHaveLength(3)
  expect((await pool.query(query('seq'))).rows).toEqual(expected)
})

it('continues job and source numbers after the last one used, even if it was deleted', async () => {
  const { dir, pg, pool, log } = await setup()
  editSqlite(dir, 'DELETE FROM jobs WHERE id = (SELECT MAX(id) FROM jobs)')
  const last = readSqlite(dir, (db) => (db.prepare(`SELECT seq FROM sqlite_sequence WHERE name = 'jobs'`).get() as { seq: number }).seq)
  await migrate(pg, dir, log)
  const { rows } = await pool.query(
    `INSERT INTO jobs (org_id, project, output_id, fingerprint, status, created_at) VALUES ($1, 'tote', 'x', 'x', 'done', now()) RETURNING id`,
    [DEFAULT_ORG_ID],
  )
  expect(Number(rows[0].id)).toBe(last + 1)
})

it('an empty 0.1.0 database and a folder without one both work', async () => {
  const { dir, pg, pool, log } = await setup()
  editSqlite(
    dir,
    ...Object.keys(ORDER)
      .reverse()
      .map((t) => `DELETE FROM ${t}`),
  )
  await migrate(pg, dir, log)
  expect(await importState(pg, dir)).toBe('done')
  const none = await setup()
  rmSync(join(none.dir, 'mintage.sqlite'))
  await migrate(none.pg, none.dir, none.log)
  expect(await importState(none.pg, none.dir)).toBe('none')
  expect(existsSync(join(none.dir, MARKER))).toBe(false)
  await expectEmpty(none.pool)
  expect((await pool.query('SELECT count(*)::int AS n FROM sqlite_import')).rows[0].n).toBe(1)
})

it('an import that dies halfway leaves nothing and can run again', async () => {
  const { dir, pg, pool, log } = await setup()
  const expected = sqliteRows(dir)
  const crash = importSqlite(pg, dir, log, {
    beforeCompare: async (trx) => {
      // 연결이 끊긴 것처럼 서버 쪽에서 끊는다.
      const { rows } = await sql<{ pid: number }>`SELECT pg_backend_pid() AS pid`.execute(trx)
      await pool.query('SELECT pg_terminate_backend($1)', [rows[0]!.pid])
    },
  })
  await expect(crash).rejects.toThrow()
  await expectEmpty(pool)
  await migrate(pg, dir, log)
  expect(await pgRows(pool)).toEqual(expected)
})

it('refuses a PostgreSQL that already has data', async () => {
  const { dir, pg, pool, log } = await setup()
  await pool.query(`INSERT INTO projects VALUES ('00000000-0000-7000-8000-00000000000b', 'mine', now())`)
  await expect(migrate(pg, dir, log)).rejects.toThrow(/projects에 이미 데이터가 있습니다/)
  expect((await pool.query('SELECT slug FROM projects')).rows).toEqual([{ slug: 'mine' }])
  expect((await pool.query('SELECT count(*)::int AS n FROM tokens')).rows[0].n).toBe(0)
})

describe('after the import', () => {
  it('refuses to start when the old server wrote to SQLite again', async () => {
    const { db, dir, pg, pool, log } = await setup()
    await migrate(pg, dir, log)
    const expected = await pgRows(pool)
    editSqlite(dir, `INSERT INTO projects VALUES ('later', '2026-12-26T00:00:00.000Z')`)
    // 서버의 로그인으로도 알아챈다.
    await expect(assertMigrated(appPg(db), dir)).rejects.toThrow(/가져온 뒤에 변경됐습니다/)
    await expect(migrate(pg, dir, log)).rejects.toThrow(/가져온 뒤에 변경됐습니다/)
    expect(await pgRows(pool)).toEqual(expected)
    // 옛 파일을 치우면 PostgreSQL 의 데이터로 뜬다.
    rmSync(join(dir, 'mintage.sqlite'))
    await assertMigrated(appPg(db), dir)
  })

  it('opening the old file without changing data is fine', async () => {
    const { dir, pg, log } = await setup()
    await migrate(pg, dir, log)
    const before = snapshot(dir)
    editSqlite(dir, 'PRAGMA journal_mode = DELETE', 'VACUUM')
    expect(snapshot(dir)['mintage.sqlite']).not.toBe(before['mintage.sqlite'])
    await assertMigrated(pg, dir)
  })

  it('does not revive the old data when the PostgreSQL volume is gone', async () => {
    const { dir, pg, log } = await setup()
    await migrate(pg, dir, log)
    const fresh = await testDb()
    const next = ownerPg(fresh, dir)
    await expect(migrate(next, dir, log)).rejects.toThrow(/이미 가져온 적이 있는데/)
    await expect(assertMigrated(next, dir)).rejects.toThrow(/이미 가져온 적이 있는데/)
    await expectEmpty(superPool(fresh))
    // 표시를 지우면 처음부터 다시 옮긴다.
    rmSync(join(dir, MARKER))
    await migrate(next, dir, log)
    expect(await importState(next, dir)).toBe('done')
  })

  it('writes the marker again if the server died right after the commit', async () => {
    const { dir, pg, log } = await setup()
    await migrate(pg, dir, log)
    rmSync(join(dir, MARKER))
    await migrate(pg, dir, log)
    expect(existsSync(join(dir, MARKER))).toBe(true)
  })
})

it('warns about files that were already missing', async () => {
  const { dir, pg, lines, log } = await setup()
  const hash = readSqlite(dir, (db) => (db.prepare(`SELECT hash FROM assets LIMIT 1`).get() as { hash: string }).hash)
  rmSync(join(dir, 'blobs/sha256', hash.slice(0, 2), hash.slice(2, 4), hash))
  await migrate(pg, dir, log)
  expect(lines).toContain(`  ${hash}`)
  expect(await importState(pg, dir)).toBe('done')
})
