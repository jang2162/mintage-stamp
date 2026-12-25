import { withSystem } from '@sillplate/db'
import type { DbMode } from '@sillplate/db'
import { sql } from 'kysely'
import type { Transaction } from 'kysely'
import type { Pg } from './pg/client.ts'
import { toJob } from './repo/jobs.ts'
import type { JobRow } from './repo/jobs.ts'
import type { OrgDatabase } from './pg/types.ts'

/**
 * 조직을 가로지르는 일. 서버에서 `withSystem` 은 이 파일에만 둔다(SQLite 를 옮기는 `sqlite-import/` 는 예외다).
 * 여기서는 무엇을 할지만 찾고, 조직의 데이터를 읽고 쓰는 일은 받은 orgId 로 만든 `Tenant` 안에서 한다.
 */
const system = <T>(pg: Pg, mode: DbMode, work: (trx: Transaction<OrgDatabase>) => Promise<T>): Promise<T> =>
  withSystem(pg.db, (trx) => work(trx as Transaction<OrgDatabase>), mode)

export type ClaimedJob = JobRow & { orgId: string }

/**
 * 모든 조직에서 가장 오래된 queued 작업을 running 으로 바꿔 돌려준다. 없으면 undefined.
 * 다른 연결이 꺼내는 중인 줄은 건너뛰므로 같은 작업을 둘이 꺼내지 않는다.
 */
export function claimNextJob(pg: Pg, mode: DbMode): Promise<ClaimedJob | undefined> {
  return system(pg, mode, async (trx) => {
    const row = await trx
      .updateTable('jobs')
      .set({ status: 'running', attempts: sql`attempts + 1`, started_at: new Date() })
      .where('id', '=', (eb) =>
        eb.selectFrom('jobs').select('id').where('status', '=', 'queued').orderBy('id').limit(1).forUpdate().skipLocked(),
      )
      .returningAll()
      .executeTakeFirst()
    return row && { ...toJob(row), orgId: row.org_id }
  })
}

/**
 * 이 프로세스가 돌리고 있지 않은 running 작업을 queued 로 되돌리고 개수를 돌려준다. 앞 프로세스가 죽었거나, DB 가 끊겨 결과를 남기지 못한 것이다.
 * 서버가 한 프로세스일 때만 맞다(`ServerLock`). startedBefore 를 주면 그보다 먼저 시작한 것만 되돌린다.
 */
export function requeueOrphanJobs(pg: Pg, mode: DbMode, own: readonly number[], startedBefore?: Date): Promise<number> {
  return system(pg, mode, async (trx) => {
    let query = trx.updateTable('jobs').set({ status: 'queued', started_at: null }).where('status', '=', 'running')
    if (startedBefore) query = query.where('started_at', '<', startedBefore)
    if (own.length > 0) query = query.where('id', 'not in', own.map(String))
    return Number((await query.executeTakeFirst()).numUpdatedRows)
  })
}

/** 모든 조직의 프로젝트. 뜰 때 재조정할 목록이다. */
export function allProjects(pg: Pg, mode: DbMode): Promise<{ orgId: string; project: string }[]> {
  return system(pg, mode, (trx) =>
    trx.selectFrom('projects').select(['org_id as orgId', 'slug as project']).orderBy('org_id').orderBy('slug').execute(),
  )
}
