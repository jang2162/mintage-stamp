import { assertMigrationsApplied, coreDbSource, getMigrationStatus, runMigrations } from '@sillplate/db'
import type { MigrationStatus, ServiceMigrator } from '@sillplate/db'
import { Migrator } from 'kysely/migration'
import type { Migration } from 'kysely/migration'
import type { Pg } from './client.ts'
import { init } from './migrations/0001-init.ts'

const SOURCES = [coreDbSource]

/** 이름순으로 적용한다. 배포한 항목은 고치지 않고 새 항목을 더한다. */
const migrations: Record<string, Migration> = {
  '0001-init': init,
}

function serviceMigrator(pg: Pg): ServiceMigrator {
  // 기록 테이블의 스키마는 한 번 정하면 바꾸지 않는다.
  const migrator = new Migrator({ db: pg.db, provider: { getMigrations: async () => migrations }, migrationTableSchema: 'public' })
  return {
    name: 'mintage-stamp',
    async migrate() {
      const { error } = await migrator.migrateToLatest()
      if (error) throw error
    },
    pending: async () => (await migrator.getMigrations()).filter((m) => !m.executedAt).length,
  }
}

/** core, 서비스의 순서로 적용한다. 두 번 돌려도 된다. */
export async function migrate(pg: Pg, log: (line: string) => void): Promise<void> {
  await runMigrations({ pool: pg.pool, sources: SOURCES, service: serviceMigrator(pg), log })
}

export function migrationStatus(pg: Pg): Promise<MigrationStatus> {
  return getMigrationStatus({ pool: pg.pool, sources: SOURCES, service: serviceMigrator(pg) })
}

/** 적용하지 않은 것이 있으면 할 명령을 담아 던진다. 서버를 시작하기 전에 부른다. */
export async function assertMigrated(pg: Pg): Promise<void> {
  await assertMigrationsApplied({ pool: pg.pool, sources: SOURCES, service: serviceMigrator(pg), command: 'mintage-server migrate' })
}
