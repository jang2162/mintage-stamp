import { getDbMode } from '@sillplate/db'
import type { DbMode } from '@sillplate/db'
import type { Kysely } from 'kysely'
import type { DatabaseConfig } from './config.ts'
import { openPg } from './pg/client.ts'
import type { Pg } from './pg/client.ts'
import { assertMigrated } from './pg/migrate.ts'
import type { ServerDatabase } from './pg/types.ts'
import { tenantOf } from './tenant.ts'
import type { Tenant } from './tenant.ts'

/** 서버가 쓰는 DB. 조직 데이터는 `tenant` 로만, 조직이 없는 테이블은 `server` 로 다룬다. */
export type Db = {
  readonly pg: Pg
  readonly mode: DbMode
  readonly server: Kysely<ServerDatabase>
  tenant(orgId: string): Tenant
  close(): Promise<void>
}

/** 마이그레이션과 SQLite 옮기기가 끝나지 않았으면 할 일을 담아 던진다. */
export async function openDb(config: DatabaseConfig): Promise<Db> {
  const pg = openPg(config)
  try {
    await assertMigrated(pg, config.dataDir)
    const mode = await getDbMode(pg.pool)
    if (!mode) throw new Error('DB 모드를 읽지 못했습니다. migrate를 먼저 실행하세요.')
    return { pg, mode, server: pg.db, tenant: (orgId) => tenantOf(pg, mode, orgId), close: () => pg.close() }
  } catch (e) {
    await pg.close()
    throw e
  }
}
