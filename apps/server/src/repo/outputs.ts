import type { Selectable } from 'kysely'
import type { OrgTx } from '../tenant.ts'
import type { OrgDatabase } from '../pg/types.ts'

export type OutputRow = {
  project: string
  id: string
  keyJson: string
  status: string
  fingerprint: string
  filesJson: string
  /** files_json 을 만든 지문. 아직 만든 적이 없으면 null. */
  filesFingerprint: string | null
  notesJson: string
  error: string | null
  expandedJson: string
  updatedAt: string
}

const map = (r: Selectable<OrgDatabase['outputs']>): OutputRow => ({
  project: r.project,
  id: r.id,
  keyJson: r.key_json,
  status: r.status,
  fingerprint: r.fingerprint,
  filesJson: r.files_json,
  filesFingerprint: r.files_fingerprint,
  notesJson: r.notes_json,
  error: r.error,
  expandedJson: r.expanded_json,
  updatedAt: r.updated_at.toISOString(),
})

export async function upsert(t: OrgTx, o: Omit<OutputRow, 'updatedAt'>): Promise<void> {
  const values = {
    key_json: o.keyJson,
    status: o.status,
    fingerprint: o.fingerprint,
    files_json: o.filesJson,
    files_fingerprint: o.filesFingerprint,
    notes_json: o.notesJson,
    // PostgreSQL 의 글자에는 NUL 이 들어가지 않는다. 오류 문구에는 무엇이든 섞일 수 있다.
    error: o.error?.replaceAll('\0', '') ?? null,
    expanded_json: o.expandedJson,
    updated_at: new Date(),
  }
  await t.trx
    .insertInto('outputs')
    .values({ org_id: t.orgId, project: o.project, id: o.id, ...values })
    .onConflict((c) => c.columns(['org_id', 'project', 'id']).doUpdateSet(values))
    .execute()
}

export async function get({ trx }: OrgTx, project: string, id: string): Promise<OutputRow | undefined> {
  const r = await trx.selectFrom('outputs').selectAll().where('project', '=', project).where('id', '=', id).executeTakeFirst()
  return r && map(r)
}

export async function list({ trx }: OrgTx, project: string): Promise<OutputRow[]> {
  return (await trx.selectFrom('outputs').selectAll().where('project', '=', project).orderBy('id').execute()).map(map)
}

export async function remove({ trx }: OrgTx, project: string, id: string): Promise<void> {
  await trx.deleteFrom('outputs').where('project', '=', project).where('id', '=', id).execute()
}
