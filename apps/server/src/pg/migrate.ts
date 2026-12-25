import { assertMigrationsApplied, coreDbSource, getMigrationStatus, runMigrations } from '@sillplate/db'
import type { MigrationStatus, ServiceMigrator } from '@sillplate/db'
import { sql } from 'kysely'
import { Migrator } from 'kysely/migration'
import type { Migration } from 'kysely/migration'
import { assertUsable, importIfNeeded, importState } from '../sqlite-import/import.ts'
import type { Pg } from './client.ts'
import { init } from './migrations/0001-init.ts'

const SOURCES = [coreDbSource]

/** 이름순으로 적용한다. 배포한 항목은 고치지 않고 새 항목을 더한다. */
const migrations: Record<string, Migration> = {
  '0001-init': init,
}

// 기록 테이블의 스키마는 한 번 정하면 바꾸지 않는다.
const migratorOf = (pg: Pg): Migrator =>
  new Migrator({ db: pg.db, provider: { getMigrations: async () => migrations }, migrationTableSchema: 'public' })

const countPending = async (migrator: Migrator): Promise<number> => (await migrator.getMigrations()).filter((m) => !m.executedAt).length

type Log = (line: string) => void

/** 스키마 다음에 0.1.0 의 SQLite 를 옮긴다. 옮기지 않은 것도 남은 일로 세므로 그 전에는 서버가 뜨지 않는다. */
function serviceMigrator(pg: Pg, dataDir: string, log: Log = () => undefined): ServiceMigrator {
  const migrator = migratorOf(pg)
  return {
    name: 'mintage-stamp',
    async migrate() {
      const { error } = await migrator.migrateToLatest()
      if (error) throw error
      await importIfNeeded(pg, dataDir, log)
    },
    async pending() {
      const schema = await countPending(migrator)
      return schema + ((await importState(pg, dataDir)) === 'pending' ? 1 : 0)
    },
  }
}

/** core, 서비스 스키마, SQLite 옮기기의 순서로 한다. 두 번 돌려도 된다. */
export async function migrate(pg: Pg, dataDir: string, log: Log): Promise<void> {
  await runMigrations({ pool: pg.pool, sources: SOURCES, service: serviceMigrator(pg, dataDir, log), log })
}

export function migrationStatus(pg: Pg, dataDir: string): Promise<MigrationStatus> {
  return getMigrationStatus({ pool: pg.pool, sources: SOURCES, service: serviceMigrator(pg, dataDir) })
}

/** 적용하거나 옮기지 않은 것이 있으면 할 일을 담아 던진다. 서버를 시작하기 전에 부른다. */
export async function assertMigrated(pg: Pg, dataDir: string): Promise<void> {
  const service = serviceMigrator(pg, dataDir)
  await assertMigrationsApplied({ pool: pg.pool, sources: SOURCES, service, command: 'mintage-server migrate' })
  assertUsable(await importState(pg, dataDir), dataDir)
}

/** 남은 스키마 마이그레이션의 수. 자주 불리는 `/ready` 가 쓰므로 SQLite 는 보지 않는다. 그것은 시작할 때 본다. */
export async function schemaPending(pg: Pg): Promise<number> {
  const { pending } = await getMigrationStatus({ pool: pg.pool, sources: SOURCES })
  return pending.length + (await countPending(migratorOf(pg)))
}

/**
 * 서버(`serve`) 전용 DB 로그인에 필요한 권한만 준다. `migrate` 를 돌린 로그인으로 부르고, 로그인은 미리 만들어 둔다.
 * 조직 테이블은 주지 않는다. `withTenant` 를 빠뜨린 질의가 권한 오류로 드러나야 한다.
 */
export async function grantAppLogin({ db }: Pg, login: string): Promise<void> {
  const role = sql.id(login)
  await db.transaction().execute(async (trx) => {
    await sql`SELECT core.grant_app_login(${sql.lit(`"${login.replaceAll('"', '""')}"`)}::regrole)`.execute(trx)
    // 시작할 때와 /ready 에서 남은 마이그레이션과 옮긴 기록을 읽는다.
    await sql`GRANT SELECT ON public.kysely_migration, public.sqlite_import TO ${role}`.execute(trx)
    await sql`GRANT SELECT, INSERT, UPDATE, DELETE ON public.sessions, public.meta TO ${role}`.execute(trx)
  })
}
