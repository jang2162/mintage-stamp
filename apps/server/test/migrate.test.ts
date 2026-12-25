import { DEFAULT_ORG_ID } from '@sillplate/config'
import { getDbMode, withTenant } from '@sillplate/db'
import { sql } from 'kysely'
import { describe, expect, it } from 'vitest'
import { assertMigrated, migrate, migrationStatus } from '../src/pg/migrate.ts'
import { appPg, MODES, ownerPg, superPool, testDb } from './pg.ts'

/** SQLite 가 없는 데이터 폴더. */
const NONE = '/nonexistent'

/** 조직과 상관없는 테이블. 새 테이블에 org_id 를 빠뜨리면 아래 시험이 실패한다. */
const SERVER_TABLES = ['kysely_migration', 'kysely_migration_lock', 'meta', 'sessions', 'sqlite_import']
const TENANT_TABLES = [
  'assets',
  'custom_presets',
  'fonts',
  'jobs',
  'outputs',
  'project_configs',
  'projects',
  'sources',
  'template_versions',
  'tokens',
]

describe.each(MODES)('migrate (%s)', (mode) => {
  it('applies to an empty database once', async () => {
    const db = await testDb(mode, { migrated: false })
    const pg = ownerPg(db)
    await expect(assertMigrated(pg, NONE)).rejects.toThrow(/mintage-server migrate/)
    await migrate(pg, NONE, () => undefined)
    expect(await getDbMode(pg.pool)).toBe(mode)
    await assertMigrated(pg, NONE)
    const lines: string[] = []
    await migrate(pg, NONE, (l) => lines.push(l))
    expect(lines).toContain('적용할 마이그레이션이 없습니다.')
    expect(await migrationStatus(pg, NONE)).toMatchObject({ pending: [], ahead: [], servicePending: 0 })
  })

  it('refuses to start while only core is migrated', async () => {
    const db = await testDb(mode)
    // 서비스 마이그레이션 하나가 남은 것처럼 만든다.
    await superPool(db).query('DELETE FROM public.kysely_migration')
    const pg = appPg(db)
    expect(await migrationStatus(pg, NONE)).toMatchObject({ pending: [], servicePending: 1 })
    await expect(assertMigrated(pg, NONE)).rejects.toThrow(/mintage-server migrate/)
  })

  it('every table with org_id has forced row level security and the policy', async () => {
    const pool = superPool(await testDb(mode))
    const { rows } = await pool.query<{ name: string; ok: boolean }>(`
      SELECT c.relname AS name, c.relrowsecurity AND c.relforcerowsecurity AND EXISTS (
        SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname AND p.policyname = 'tenant_isolation'
      ) AND a.attnotnull AS ok
      FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'org_id' AND NOT a.attisdropped
      WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') ORDER BY 1`)
    expect(rows).toEqual(TENANT_TABLES.map((name) => ({ name, ok: true })))
  })

  it('every table without org_id is on the allow list', async () => {
    const pool = superPool(await testDb(mode))
    const { rows } = await pool.query<{ name: string }>(`
      SELECT c.relname AS name FROM pg_class c
      WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p')
        AND NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'org_id' AND NOT a.attisdropped) ORDER BY 1`)
    expect(rows.map((r) => r.name)).toEqual(SERVER_TABLES)
  })

  it('unique constraints of tenant tables start with org_id', async () => {
    const pool = superPool(await testDb(mode))
    const { rows } = await pool.query<{ name: string; first: string }>(`
      SELECT i.indexrelid::regclass::text AS name, a.attname AS first
      FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attname = 'org_id'
      JOIN pg_attribute f ON f.attrelid = i.indrelid AND f.attnum = i.indkey[0]
      WHERE i.indisunique AND f.attname <> 'org_id' ORDER BY 1`)
    // 전역에서 하나인 ID 둘만 예외다.
    expect(rows.map((r) => r.name)).toEqual(['jobs_pkey', 'tokens_pkey'])
  })

  it('text sorts by bytes like SQLite', async () => {
    const db = await testDb(mode)
    const pg = appPg(db)
    const names = ['b', 'a-b', 'ab', 'a/b', 'a.b', 'aB', 'B', '가', 'a_b']
    const rows = await withTenant(
      pg.db,
      DEFAULT_ORG_ID,
      async (trx) => {
        for (const slug of names) await sql`INSERT INTO projects VALUES (${DEFAULT_ORG_ID}, ${slug}, now())`.execute(trx)
        return (await sql<{ slug: string }>`SELECT slug FROM projects ORDER BY slug`.execute(trx)).rows.map((r) => r.slug)
      },
      mode,
    )
    expect(rows).toEqual([...names].sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b))))
  })
})

it('the server login sees tenant tables only inside withTenant', async () => {
  const pg = appPg(await testDb('roles'))
  for (const table of TENANT_TABLES) {
    await expect(pg.pool.query(`SELECT 1 FROM public.${table}`), table).rejects.toThrow(/permission denied/)
  }
  // 조직 안에서는 세션의 해시를 읽지 못한다.
  await expect(withTenant(pg.db, DEFAULT_ORG_ID, (trx) => sql`SELECT * FROM sessions`.execute(trx), 'roles')).rejects.toThrow(
    /permission denied/,
  )
})
