import type { Selectable } from 'kysely'
import type { OrgTx } from '../tenant.ts'
import type { OrgDatabase } from '../pg/types.ts'

/** 작업을 꺼내거나 끊긴 작업을 되돌리는 일은 조직을 가로지르므로 `system.ts` 에 있다. */

export type JobStatus = OrgDatabase['jobs']['status']
export type FinalStatus = 'done' | 'failed' | 'superseded'

export type JobRow = {
  id: number
  project: string
  outputId: string
  fingerprint: string
  status: JobStatus
  error: string | null
  attempts: number
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
}

export const toJob = (r: Selectable<OrgDatabase['jobs']>): JobRow => ({
  id: Number(r.id),
  project: r.project,
  outputId: r.output_id,
  fingerprint: r.fingerprint,
  status: r.status,
  error: r.error,
  attempts: r.attempts,
  createdAt: r.created_at.toISOString(),
  startedAt: r.started_at?.toISOString() ?? null,
  finishedAt: r.finished_at?.toISOString() ?? null,
})

export async function enqueue(t: OrgTx, project: string, outputId: string, fingerprint: string): Promise<JobRow> {
  const row = await t.trx
    .insertInto('jobs')
    .values({ org_id: t.orgId, project, output_id: outputId, fingerprint, status: 'queued', created_at: new Date() })
    .returningAll()
    .executeTakeFirstOrThrow()
  return toJob(row)
}

export async function get({ trx }: OrgTx, id: number): Promise<JobRow | undefined> {
  const r = await trx.selectFrom('jobs').selectAll().where('id', '=', String(id)).executeTakeFirst()
  return r && toJob(r)
}

/** 작업이 아직 expected 상태일 때만 끝낸다. 바꿨으면 true. */
export async function finishIf(
  { trx }: OrgTx,
  id: number,
  expected: JobStatus,
  status: FinalStatus,
  error: string | null = null,
): Promise<boolean> {
  const result = await trx
    .updateTable('jobs')
    .set({ status, error, finished_at: new Date() })
    .where('id', '=', String(id))
    .where('status', '=', expected)
    .executeTakeFirst()
  return result.numUpdatedRows > 0n
}

/** 같은 출력의 대기 중 작업을 superseded 로 닫는다. */
export async function supersedeQueued({ trx }: OrgTx, project: string, outputId: string): Promise<void> {
  await trx
    .updateTable('jobs')
    .set({ status: 'superseded', finished_at: new Date() })
    .where('project', '=', project)
    .where('output_id', '=', outputId)
    .where('status', '=', 'queued')
    .execute()
}

/** 같은 출력·지문의 queued 또는 running 작업이 있는가. */
export async function hasActive({ trx }: OrgTx, project: string, outputId: string, fingerprint: string): Promise<boolean> {
  const row = await trx
    .selectFrom('jobs')
    .select('id')
    .where('project', '=', project)
    .where('output_id', '=', outputId)
    .where('fingerprint', '=', fingerprint)
    .where('status', 'in', ['queued', 'running'])
    .limit(1)
    .executeTakeFirst()
  return row !== undefined
}
