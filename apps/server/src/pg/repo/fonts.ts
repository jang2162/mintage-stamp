import type { OrgTx } from '../../tenant.ts'

export type FontRow = { name: string; weight: number; style: string; hash: string }

export async function put(t: OrgTx, f: FontRow): Promise<void> {
  await t.trx
    .insertInto('fonts')
    .values({ org_id: t.orgId, name: f.name, weight: f.weight, style: f.style, hash: f.hash })
    .onConflict((c) => c.columns(['org_id', 'name', 'weight', 'style']).doUpdateSet({ hash: f.hash }))
    .execute()
}

export function list({ trx }: OrgTx): Promise<FontRow[]> {
  return trx.selectFrom('fonts').select(['name', 'weight', 'style', 'hash']).orderBy('name').orderBy('weight').orderBy('style').execute()
}
