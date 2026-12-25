import type { Selectable } from 'kysely'
import type { OrgTx } from '../tenant.ts'
import type { OrgDatabase } from '../pg/types.ts'

export type Scope = 'read' | 'push' | 'admin'

export type TokenRow = {
  id: string
  name: string
  scope: Scope
  /** null 이면 조직의 모든 프로젝트. */
  project: string | null
  hash: string
  createdAt: string
  revokedAt: string | null
  lastUsedAt: string | null
}

const map = (r: Selectable<OrgDatabase['tokens']>): TokenRow => ({
  id: r.id,
  name: r.name,
  scope: r.scope,
  project: r.project,
  hash: r.hash,
  createdAt: r.created_at.toISOString(),
  revokedAt: r.revoked_at?.toISOString() ?? null,
  lastUsedAt: r.last_used_at?.toISOString() ?? null,
})

/** hash 는 토큰 원문의 sha256Hex. 원문은 저장하지 않는다. */
export async function put(t: OrgTx, token: Pick<TokenRow, 'id' | 'name' | 'scope' | 'project' | 'hash'>): Promise<TokenRow> {
  const { id, name, scope, project, hash } = token
  const values = { id, org_id: t.orgId, name, scope, project, hash, created_at: new Date() }
  return map(await t.trx.insertInto('tokens').values(values).returningAll().executeTakeFirstOrThrow())
}

/** 이 조직의 폐기되지 않은 토큰만 찾는다. */
export async function findActiveByHash({ trx }: OrgTx, hash: string): Promise<TokenRow | undefined> {
  const r = await trx.selectFrom('tokens').selectAll().where('hash', '=', hash).where('revoked_at', 'is', null).executeTakeFirst()
  return r && map(r)
}

/** 폐기되지 않은 토큰. 목록 화면은 폐기한 토큰을 보이지 않는다. */
export async function listActive({ trx }: OrgTx): Promise<TokenRow[]> {
  return (await trx.selectFrom('tokens').selectAll().where('revoked_at', 'is', null).orderBy('created_at').orderBy('id').execute()).map(map)
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/** 폐기했으면 true. 없거나 이미 폐기한 토큰이면 false. */
export async function revoke({ trx }: OrgTx, id: string): Promise<boolean> {
  // 주소에서 온 값이다. UUID 가 아니면 DB 가 「없음」 이 아니라 오류를 낸다.
  if (!UUID.test(id)) return false
  const query = trx.updateTable('tokens').set({ revoked_at: new Date() }).where('id', '=', id).where('revoked_at', 'is', null)
  return (await query.executeTakeFirst()).numUpdatedRows > 0n
}

/** 마지막 사용 시각을 남길 때인가. 요청마다 쓰지 않도록 저장값과 같은 분(ISO 문자열의 앞 16자, UTC)이면 거짓이다. */
export const needsTouch = (row: TokenRow, now: Date = new Date()): boolean =>
  row.lastUsedAt?.slice(0, 16) !== now.toISOString().slice(0, 16)

/** 마지막 사용 시각을 남긴다. */
export async function touch({ trx }: OrgTx, row: TokenRow, now: Date = new Date()): Promise<void> {
  await trx.updateTable('tokens').set({ last_used_at: now }).where('id', '=', row.id).execute()
}
