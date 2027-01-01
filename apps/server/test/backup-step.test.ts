// compose.yaml 의 backup 단계. DB 를 바꾸는 버전을 처음 적용하기 전에만 백업해야 한다.
// 마이그레이션이 늘었는데 이 단계를 고치지 않으면 백업 없이 조용히 지나간다. 그것을 여기서 막는다.
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runMigrations } from '@sillplate/db'
import { Migrator } from 'kysely/migration'
import { describe, expect, it, onTestFinished } from 'vitest'
import { migrations, SOURCES } from '../src/pg/migrate.ts'
import { ownerPg, superPool, testDb } from './pg.ts'
import type { TestDb } from './pg.ts'

/**
 * 버전마다 처음 나간 마이그레이션. 오래된 것부터다. 낸 버전의 줄은 고치지 않는다.
 *
 * 마이그레이션을 더했으면(`@sillplate/*` 를 올려 늘어난 것도) 다음 버전의 줄을 새로 만들어 적고 compose.yaml 의 backup 을 함께 고친다:
 * 파일 이름(before-<버전>.dump), state 의 판정(새 마이그레이션이 만드는 것이 있는가), 주석과 echo 의 버전.
 */
const SHIPPED: Record<string, string[]> = {
  '0.2.0': ['@sillplate/db 0001_core_foundation.sql', '@sillplate/db 0002_service_adoption.sql', 'server 0001-init'],
  '0.3.0': ['@sillplate/auth 0001_auth.sql', '@sillplate/auth 0002_second_factor.sql'],
}
const versions = Object.keys(SHIPPED)
const newest = versions.at(-1)!

const read = (path: string) => readFileSync(join(import.meta.dirname, '../../..', path), 'utf8')
const compose = read('compose.yaml')
const step = compose.match(/^ {2}backup:\n([\s\S]*?)^ {2}[#\w]/m)![1]!.replaceAll('$$', '$')
const stateSql = step.match(/psql -XAtc "(select case [^"]+)"/)![1]!

/** names 에 든 마이그레이션만 적용한 DB. */
async function databaseWith(names: string[]): Promise<TestDb> {
  const target = await testDb('roles', { migrated: false })
  if (names.length === 0) return target
  const pg = ownerPg(target)
  const root = mkdtempSync(join(tmpdir(), 'mintage-migrations-'))
  onTestFinished(() => rmSync(root, { recursive: true, force: true }))
  const sources = SOURCES.flatMap((source, i) => {
    const files = readdirSync(source.dir).filter((f) => names.includes(`${source.name} ${f}`))
    if (files.length === 0) return []
    const dir = join(root, String(i))
    mkdirSync(dir)
    for (const f of files) cpSync(join(source.dir, f), join(dir, f))
    return [{ ...source, dir }]
  })
  const own = Object.fromEntries(Object.entries(migrations).filter(([name]) => names.includes(`server ${name}`)))
  await runMigrations({
    pool: pg.pool,
    sources,
    service: {
      name: 'mintage-stamp',
      async migrate() {
        const migrator = new Migrator({ db: pg.db, provider: { getMigrations: async () => own }, migrationTableSchema: 'public' })
        const { error } = await migrator.migrateToLatest()
        if (error) throw error
      },
      pending: async () => 0,
    },
  })
  return target
}

const stateOf = async (target: TestDb) => Object.values((await superPool(target).query<Record<string, string>>(stateSql)).rows[0]!)[0]

describe('backup', () => {
  it('must be changed together with the migrations', () => {
    const now = [
      ...SOURCES.flatMap((s) => readdirSync(s.dir).map((f) => `${s.name} ${f}`)),
      ...Object.keys(migrations).map((m) => `server ${m}`),
    ]
    const known = Object.values(SHIPPED).flat()
    expect(
      now.filter((m) => !known.includes(m)),
      '새 마이그레이션이 있다. 이 파일의 SHIPPED 에 적힌 대로 compose.yaml 의 backup 을 고친다',
    ).toEqual([])
    expect(
      known.filter((m) => !now.includes(m)),
      '낸 마이그레이션은 지우거나 이름을 바꾸지 않는다',
    ).toEqual([])
  })

  it('names the last version that changed the database', () => {
    expect(step).toContain(`file=/backups/before-${newest}.dump`)
    expect(new Set([...step.matchAll(/\b\d+\.\d+\.\d+\b/g)].map(([v]) => v))).toEqual(new Set([newest]))
    // 사람이 파일을 꺼내고 되돌리는 글과 이미지 검사도 같은 파일을 가리킨다.
    for (const path of [
      'scripts/image-check.sh',
      'docs/guides/deploy.md',
      'docs/manual/en/how-to/deploy-server.md',
      'docs/manual/ko/how-to/deploy-server.md',
    ]) {
      expect(new Set(read(path).match(/before-[\d.]+\.dump/g)), path).toEqual(new Set([`before-${newest}.dump`]))
    }
  })

  it('skips an empty database and one that has the migrations, and saves the ones before', async () => {
    expect(await stateOf(await databaseWith([]))).toBe('empty')
    for (const [i, version] of versions.entries()) {
      const target = await databaseWith(
        Object.values(SHIPPED)
          .slice(0, i + 1)
          .flat(),
      )
      expect(await stateOf(target), version).toBe(version === newest ? 'applied' : 'before')
    }
  })
})
