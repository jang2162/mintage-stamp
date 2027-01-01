import { adoptInstance, authGrants, authSource } from '@sillplate/auth'
import {
  assertMigrationsApplied,
  coreDbSource,
  dbReadiness,
  getMigrationStatus,
  grantAppLogin as grantLogin,
  runMigrations,
} from '@sillplate/db'
import type { MigrationStatus, ReadinessCheck, ServiceMigrator } from '@sillplate/db'
import { Migrator } from 'kysely/migration'
import type { Migration } from 'kysely/migration'
import { assertUsable, importIfNeeded, importState } from '../sqlite-import/import.ts'
import type { Pg } from './client.ts'
import * as previousAdminToken from '../repo/previous-admin-token.ts'
import { init } from './migrations/0001-init.ts'

export const SOURCES = [coreDbSource, authSource]

/** 이름순으로 적용한다. 배포한 항목은 고치지 않고 새 항목을 더한다. */
export const migrations: Record<string, Migration> = {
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
      const imported = await importIfNeeded(pg, dataDir, log)
      await adoptOldServer(pg, imported, log)
    },
    async pending() {
      const schema = await countPending(migrator)
      return schema + ((await importState(pg, dataDir)) === 'pending' ? 1 : 0)
    },
  }
}

/**
 * 0.2.x 까지 쓰던 서버면 관리자 토큰을 옮기고, 계정을 만들기 전에도 토큰을 받게 한다.
 * core 의 마이그레이션은 `public` 에 테이블이 있는지로 쓰던 서버를 알아본다. 0.1.0 에서 바로 올리면 그때는 SQLite 를 옮기기 전이라
 * 비어 있다. 여기서 표시하지 않으면 누군가 계정을 만들 때까지 CLI 의 토큰이 모두 401 이다.
 */
async function adoptOldServer(pg: Pg, imported: boolean, log: Log): Promise<void> {
  const token = await previousAdminToken.carryOver(pg.db)
  if (token?.isNew) {
    log(
      `MINTAGE_ADMIN_TOKEN이던 토큰은 ${token.expiresAt.slice(0, 10)}까지 계속 쓸 수 있습니다. 그 전에 웹의 토큰 화면에서 새 토큰으로 교체하세요.`,
    )
  }
  if (token || imported) await adoptInstance(pg.pool)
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

/** `/ready` 가 보는 것. 자주 불리므로 SQLite 는 보지 않는다. 그것은 시작할 때 본다. */
export function readinessOf(probe: Pg): ReadinessCheck[] {
  const migrator = migratorOf(probe)
  return dbReadiness(probe.pool, SOURCES, { service: { pending: () => countPending(migrator) } })
}

/**
 * 서버(`serve`) 전용 DB 로그인에 필요한 권한만 준다. `migrate` 를 돌린 로그인으로 부르고, 로그인은 미리 만들어 둔다.
 * 조직 테이블은 주지 않는다. `withTenant` 를 빠뜨린 질의가 권한 오류로 드러나야 한다.
 */
export const grantAppLogin = ({ pool }: Pg, login: string): Promise<void> =>
  grantLogin({
    pool,
    login,
    grants: [
      // 시작할 때와 /ready 에서 남은 마이그레이션과 옮긴 기록을 읽는다.
      { tables: ['public.kysely_migration', 'public.sqlite_import'], privileges: ['SELECT'] },
      { tables: ['public.meta'], privileges: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] },
      ...authGrants,
    ],
  })
