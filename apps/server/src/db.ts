import { getDbMode } from '@sillplate/db'
import type { DbMode } from '@sillplate/db'
import type { Kysely } from 'kysely'
import type { DatabaseConfig } from './config.ts'
import { openPg, openProbe } from './pg/client.ts'
import type { Pg } from './pg/client.ts'
import { assertMigrated, schemaPending } from './pg/migrate.ts'
import type { ServerDatabase } from './pg/types.ts'
import { tenantOf } from './tenant.ts'
import type { Tenant } from './tenant.ts'

/** 문제가 있으면 던진다. */
type Ready = { db(): Promise<void>; migrations(): Promise<void> }

/** 서버가 쓰는 DB. 조직 데이터는 `tenant` 로만, 조직이 없는 테이블은 `server` 로 다룬다. */
export type Db = {
  readonly pg: Pg
  readonly mode: DbMode
  readonly server: Kysely<ServerDatabase>
  tenant(orgId: string): Tenant
  /** `/ready` 가 보는 것. 요청의 풀이 가득 차 있어도 답하도록 따로 연결한다. */
  readonly ready: Ready
  close(): Promise<void>
}

/** 마이그레이션과 SQLite 옮기기가 끝나지 않았으면 할 일을 담아 던진다. */
export async function openDb(config: DatabaseConfig): Promise<Db> {
  const pg = openPg(config)
  const probe = openProbe(config)
  const close = async () => void (await Promise.all([pg.close(), probe.close()]))
  try {
    await assertMigrated(pg, config.dataDir)
    const mode = await getDbMode(pg.pool)
    if (!mode) throw new Error('DB 모드를 읽지 못했습니다. migrate를 먼저 실행하세요.')
    const ready: Ready = {
      db: async () => void (await probe.pool.query('SELECT 1')),
      migrations: async () => {
        const pending = await schemaPending(probe)
        if (pending > 0) throw new Error(`pending migrations: ${pending}`)
      },
    }
    return { pg, mode, server: pg.db, tenant: (orgId) => tenantOf(pg, mode, orgId), ready, close }
  } catch (e) {
    await close()
    throw e
  }
}
