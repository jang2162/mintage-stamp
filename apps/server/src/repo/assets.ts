import type { Selectable } from 'kysely'
import type { OrgTx } from '../tenant.ts'
import type { OrgDatabase } from '../pg/types.ts'

export type AssetRow = { hash: string; contentType: string; size: number; createdAt: string }

const map = (r: Selectable<OrgDatabase['assets']>): AssetRow => ({
  hash: r.hash,
  contentType: r.content_type,
  size: r.size,
  createdAt: r.created_at.toISOString(),
})

/** 이미 있으면 그대로 두고 created: false. */
export async function put(t: OrgTx, project: string, a: Omit<AssetRow, 'createdAt'>): Promise<{ row: AssetRow; created: boolean }> {
  const added = await t.trx
    .insertInto('assets')
    .values({ org_id: t.orgId, project, hash: a.hash, content_type: a.contentType, size: a.size, created_at: new Date() })
    .onConflict((c) => c.doNothing())
    .returningAll()
    .executeTakeFirst()
  return { row: added ? map(added) : (await get(t, project, a.hash))!, created: added !== undefined }
}

export async function get({ trx }: OrgTx, project: string, hash: string): Promise<AssetRow | undefined> {
  const r = await trx.selectFrom('assets').selectAll().where('project', '=', project).where('hash', '=', hash).executeTakeFirst()
  return r && map(r)
}

/** 올린 순서. */
export async function list({ trx }: OrgTx, project: string): Promise<AssetRow[]> {
  const rows = await trx.selectFrom('assets').selectAll().where('project', '=', project).orderBy('created_at').orderBy('hash').execute()
  return rows.map(map)
}

export async function hashes({ trx }: OrgTx, project: string): Promise<Set<string>> {
  const rows = await trx.selectFrom('assets').select('hash').where('project', '=', project).execute()
  return new Set(rows.map((r) => r.hash))
}
