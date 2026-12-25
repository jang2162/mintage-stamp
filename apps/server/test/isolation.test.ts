import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { DEFAULT_ORG_ID } from '@sillplate/config'
import { sql } from 'kysely'
import { describe, expect, it } from 'vitest'
import type { Pg } from '../src/pg/client.ts'
import { migrate } from '../src/pg/migrate.ts'
import { lockOrg, lockProject } from '../src/pg/repo/locks.ts'
import { allProjects, claimNextJob, requeueOrphanJobs } from '../src/system.ts'
import { tenantOf } from '../src/tenant.ts'
import type { Tenant } from '../src/tenant.ts'
import { fixtureDir } from './fixture-data.ts'
import { appPg, MODES, ownerPg, superPool, testDb } from './pg.ts'
import type { Mode } from './pg.ts'
import * as repo from './repo-pg.ts'

const ORG_B = '00000000-0000-7000-8000-00000000000b'

/** 조직 A(기본 조직)에 표본이 들어 있고 조직 B 는 비어 있다. */
async function twoOrgs(mode: Mode) {
  const target = await testDb(mode)
  const dir = fixtureDir('killed')
  await migrate(ownerPg(target, dir), dir, () => undefined)
  const pg = appPg(target)
  return { pg, pool: superPool(target), a: tenantOf(pg, mode, DEFAULT_ORG_ID), b: tenantOf(pg, mode, ORG_B) }
}

const tenantTables = async (pg: Pg): Promise<string[]> =>
  (
    await pg.pool.query<{ name: string }>(
      `SELECT c.relname AS name FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'org_id' AND NOT a.attisdropped
       WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') ORDER BY 1`,
    )
  ).rows.map((r) => r.name)

const affected = async (tenant: Tenant, query: ReturnType<typeof sql>): Promise<number> =>
  tenant.run(async ({ trx }) => Number((await query.execute(trx)).numAffectedRows ?? 0n))

describe.each(MODES)('organization B cannot touch organization A (%s)', (mode) => {
  it('every tenant table: read, update, delete, insert, move', async () => {
    const { pg, pool, a, b } = await twoOrgs(mode)
    const tables = await tenantTables(pg)
    expect(tables).toHaveLength(10)
    for (const name of tables) {
      const table = sql.table(name)
      const count = async (tenant: Tenant) =>
        tenant.run(async ({ trx }) => (await sql<{ n: number }>`SELECT count(*)::int AS n FROM ${table}`.execute(trx)).rows[0]!.n)
      const before = (await pool.query(`SELECT * FROM public.${name} ORDER BY 1, 2, 3`)).rows
      expect(await count(a), name).toBe(before.length)
      expect(before.length, name).toBeGreaterThan(0)
      expect(await count(b), name).toBe(0)
      expect(await affected(b, sql`UPDATE ${table} SET org_id = org_id`), name).toBe(0)
      expect(await affected(b, sql`UPDATE ${table} SET org_id = ${ORG_B}`), name).toBe(0)
      expect(await affected(b, sql`DELETE FROM ${table}`), name).toBe(0)
      // A 의 이름으로 넣기, A 의 행을 B 로 옮기기.
      const row = { ...before[0], org_id: DEFAULT_ORG_ID }
      const insert = sql`INSERT INTO ${table} SELECT * FROM jsonb_populate_record(NULL::${table}, ${JSON.stringify(row)}::jsonb)`
      await expect(affected(b, insert), name).rejects.toThrow(/row-level security/)
      await expect(affected(a, sql`UPDATE ${table} SET org_id = ${ORG_B}`), name).rejects.toThrow(/row-level security|foreign key/)
      expect((await pool.query(`SELECT * FROM public.${name} ORDER BY 1, 2, 3`)).rows, name).toEqual(before)
    }
  })

  it('a row of B cannot point to a project of A', async () => {
    const { b } = await twoOrgs(mode)
    const source = { project: 'tote', slot: 's', locale: '*', hash: 'h', contentType: 'image/png', size: 1 }
    await expect(b.run((t) => repo.sources.put(t, source))).rejects.toThrow(/foreign key/)
    await expect(b.run((t) => repo.jobs.enqueue(t, 'tote', 'o', 'f'))).rejects.toThrow(/foreign key/)
    await expect(b.run((t) => repo.configs.insert(t, 'tote', '{}', null))).rejects.toThrow(/foreign key/)
    const token = { id: ORG_B, name: 'n', scope: 'read', project: 'tote', hash: 'h' } as const
    await expect(b.run((t) => repo.tokens.put(t, token))).rejects.toThrow(/foreign key/)
  })

  it('B sees nothing through the repositories and keeps its own rows of the same name', async () => {
    const { pool, a, b } = await twoOrgs(mode)
    const { hash } = (await pool.query<{ hash: string }>('SELECT hash FROM tokens WHERE revoked_at IS NULL LIMIT 1')).rows[0]!
    const { hash: blob } = (await pool.query<{ hash: string }>(`SELECT hash FROM sources WHERE project = 'tote' LIMIT 1`)).rows[0]!
    const beforeA = await a.run(async (t) => ({ presets: await repo.presets.list(t), fonts: await repo.fonts.list(t) }))
    await b.run(async (t) => {
      expect(await repo.projects.list(t)).toEqual([])
      expect(await repo.projects.detail(t, 'tote')).toBeUndefined()
      expect(await repo.projects.blobContentType(t, 'tote', blob)).toBeUndefined()
      expect(await repo.tokens.findActiveByHash(t, hash)).toBeUndefined()
      expect(await repo.presets.list(t)).toEqual([])
      expect(await repo.presets.usersByPreset(t)).toEqual(new Map())
      expect(await repo.fonts.list(t)).toEqual([])
      expect(await repo.jobs.get(t, 1)).toBeUndefined()
      expect(await repo.jobs.finishIf(t, 1, 'done', 'failed')).toBe(false)
      expect(await lockProject(t, 'tote')).toBe(false)

      await repo.projects.ensure(t, 'tote')
      expect(await repo.presets.insert(t, 'card', '{"mine":true}')).toBe(true)
      await repo.fonts.put(t, { name: 'Inter', weight: 700, style: 'italic', hash: 'mine' })
      expect(await repo.configs.insert(t, 'tote', '{"profiles":{}}', null)).toBe(1)
    })
    expect(await a.run(async (t) => ({ presets: await repo.presets.list(t), fonts: await repo.fonts.list(t) }))).toEqual(beforeA)
    await b.run((t) => repo.projects.remove(t, 'tote'))
    expect(await a.run((t) => repo.projects.exists(t, 'tote'))).toBe(true)
    expect(await a.run((t) => repo.configs.current(t, 'tote'))).toMatchObject({ version: 2 })
  })

  it('jobs of both organizations are claimed with their own organization', async () => {
    const { pg, pool, a, b } = await twoOrgs(mode)
    await b.run(async (t) => {
      await repo.projects.ensure(t, 'tote')
      await repo.jobs.enqueue(t, 'tote', 'mine', 'f')
    })
    const { rows } = await pool.query<{ id: number; orgId: string }>(
      `SELECT id::int, org_id AS "orgId" FROM jobs WHERE status = 'queued' ORDER BY id`,
    )
    // 여럿이 한꺼번에 꺼내도 겹치거나 빠지지 않는다.
    const claimed = await Promise.all(Array.from({ length: rows.length + 3 }, () => claimNextJob(pg, mode)))
    const got = claimed.flatMap((j) => (j ? [{ id: j.id, orgId: j.orgId }] : [])).sort((x, y) => x.id - y.id)
    expect(got).toEqual(rows)
    expect(new Set(got.map((j) => j.orgId))).toEqual(new Set([DEFAULT_ORG_ID, ORG_B]))
    expect(await claimNextJob(pg, mode)).toBeUndefined()

    const mine = got.find((j) => j.orgId === ORG_B)!
    expect(await a.run((t) => repo.jobs.get(t, mine.id))).toBeUndefined()
    expect(await b.run((t) => repo.jobs.get(t, mine.id))).toMatchObject({ status: 'running', attempts: 1 })
    // 표본에서 꺼질 때 돌던 작업 하나까지 되돌리고, 이 프로세스가 돌리는 것은 남긴다.
    expect(await requeueOrphanJobs(pg, mode, [mine.id])).toBe(rows.length)
    expect(await b.run((t) => repo.jobs.get(t, mine.id))).toMatchObject({ status: 'running' })
    expect(await requeueOrphanJobs(pg, mode, [])).toBe(1)
    expect(await allProjects(pg, mode)).toEqual([
      ...['tote', 'tote-notes', 'tote0'].map((project) => ({ orgId: DEFAULT_ORG_ID, project })),
      { orgId: ORG_B, project: 'tote' },
    ])
  })
})

describe('locks', () => {
  it('two saves of one project take turns, so version numbers never collide', async () => {
    const { a } = await twoOrgs('roles')
    const save = () =>
      a.run(async (t) => {
        await lockOrg(t, 'shared')
        expect(await lockProject(t, 'tote')).toBe(true)
        return repo.configs.insert(t, 'tote', '{}', null)
      })
    const versions = await Promise.all(Array.from({ length: 8 }, save))
    expect(versions.sort((x, y) => x - y)).toEqual([3, 4, 5, 6, 7, 8, 9, 10])
  })

  it('an exclusive organization lock waits for shared ones and does not block another organization', async () => {
    const { a, b } = await twoOrgs('roles')
    const events: string[] = []
    let release = (): void => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    let started = (): void => {}
    const locked = new Promise<void>((resolve) => (started = resolve))
    const reader = a.run(async (t) => {
      await lockOrg(t, 'shared')
      started()
      await held
      events.push('reader done')
    })
    await locked
    await a.run((t) => lockOrg(t, 'shared'))
    await b.run((t) => lockOrg(t, 'exclusive'))
    const writer = a.run(async (t) => {
      await lockOrg(t, 'exclusive')
      events.push('writer in')
    })
    // 기다리지 않고 들어갔다면 이 왕복 사이에 끝났을 것이다.
    await a.run(({ trx }) => sql`SELECT pg_sleep(0.1)`.execute(trx))
    expect(events).toEqual([])
    release()
    await Promise.all([reader, writer])
    expect(events).toEqual(['reader done', 'writer in'])
  })
})

it('withTenant and withSystem are called only where they belong', () => {
  const src = join(import.meta.dirname, '../src')
  const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts'))
  const using = (name: string) =>
    files
      .filter((f) => new RegExp(`\\b${name}\\(`).test(readFileSync(join(src, f), 'utf8')))
      .map((f) => relative(src, join(src, f)))
      .sort()
  expect(files.length).toBeGreaterThan(30)
  expect(using('withTenant')).toEqual(['tenant.ts'])
  expect(using('withSystem')).toEqual(['sqlite-import/import.ts', 'system.ts'])
})

it('the pool type does not know tenant tables', async () => {
  const pg = appPg(await testDb())
  // @ts-expect-error 조직 테이블은 `Tenant.run` 안에서만 보인다. 이 오류가 사라지면 타입 검사가 실패한다.
  await expect(pg.db.selectFrom('projects').selectAll().execute()).rejects.toThrow(/permission denied/)
})
