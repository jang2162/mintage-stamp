import { createDb } from '@sillplate/db'
import type { DbHandle } from '@sillplate/db'
import type { Kysely } from 'kysely'
import type { DatabaseConfig } from '../config.ts'
import type { ServerDatabase } from './types.ts'
import { log } from '../log.ts'

export type Pg = Omit<DbHandle, 'db'> & { db: Kysely<ServerDatabase> }

const onError = (error: Error) => log.error(`[db] 연결이 끊겼습니다: ${error.message}`)

/** 서버가 쓰는 풀. DB 가 답하지 않을 때 요청이 끝없이 기다리지 않게 시간을 제한한다. */
export function openPg(config: DatabaseConfig): Pg {
  // 하나는 서버 잠금이 늘 쥐고 있다.
  const pool = { ...config, DATABASE_POOL_MAX: Math.max(3, config.DATABASE_POOL_MAX) }
  return createDb(pool, { onError, connectionTimeoutMs: 5_000, queryTimeoutMs: 30_000 }) as Pg
}

/** 마이그레이션과 자료 옮기기가 쓰는 풀. 한 문장이 오래 걸릴 수 있어 질의 시간을 제한하지 않는다. */
export function openPgForMigration(config: DatabaseConfig): Pg {
  // 마이그레이션은 잠금 연결 말고 하나를 더 쓴다.
  return createDb({ ...config, DATABASE_POOL_MAX: Math.max(2, config.DATABASE_POOL_MAX) }, { onError, connectionTimeoutMs: 5_000 }) as Pg
}
