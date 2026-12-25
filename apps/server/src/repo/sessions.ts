import { createHash } from 'node:crypto'
import type { Kysely } from 'kysely'
import type { ServerDatabase } from '../pg/types.ts'

/** 관리 토큰의 웹 세션. 조직의 데이터가 아니라 풀에서 바로 다룬다. */
type Db = Kysely<ServerDatabase>

/** 세션 id 원문은 저장하지 않는다. 쿠키 값의 sha256(hex) 로만 찾는다. */
export const sha256Session = (id: string): string => createHash('sha256').update(id).digest('hex')

export async function create(db: Db, idHash: string, createdAt: Date, expiresAt: Date): Promise<void> {
  await db.insertInto('sessions').values({ id_hash: idHash, created_at: createdAt, expires_at: expiresAt }).execute()
}

/** 만료되지 않은 세션이 있는지 본다. 만료됐으면 그 행을 지운다. */
export async function isValid(db: Db, idHash: string, now: Date = new Date()): Promise<boolean> {
  const row = await db.selectFrom('sessions').select('expires_at').where('id_hash', '=', idHash).executeTakeFirst()
  if (!row) return false
  if (row.expires_at > now) return true
  await remove(db, idHash)
  return false
}

/** 만료된 세션을 모두 지운다. 다시 오지 않는 브라우저의 것이 쌓이지 않게 로그인할 때 부른다. */
export async function removeExpired(db: Db, now: Date = new Date()): Promise<void> {
  await db.deleteFrom('sessions').where('expires_at', '<=', now).execute()
}

export async function remove(db: Db, idHash: string): Promise<void> {
  await db.deleteFrom('sessions').where('id_hash', '=', idHash).execute()
}

/**
 * 관리 토큰이 지난 기동 때와 다르면 모든 세션을 지우고 새 해시를 남긴다.
 * 첫 기동(저장값 없음)도 「다름」으로 본다 — 지울 세션이 없으니 결과는 같다.
 */
export async function rotateSessionsIfAdminChanged(db: Db, adminToken: string): Promise<void> {
  const value = createHash('sha256').update(adminToken).digest('hex')
  await db.transaction().execute(async (trx) => {
    const row = await trx.selectFrom('meta').select('value').where('key', '=', 'admin_token_hash').executeTakeFirst()
    if (row?.value === value) return
    await trx.deleteFrom('sessions').execute()
    await trx
      .insertInto('meta')
      .values({ key: 'admin_token_hash', value })
      .onConflict((c) => c.column('key').doUpdateSet({ value }))
      .execute()
  })
}
