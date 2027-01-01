import { createHash } from 'node:crypto'
import type { Kysely } from 'kysely'
import type { ServerDatabase } from '../pg/types.ts'

/**
 * 0.2.x 까지 `MINTAGE_ADMIN_TOKEN` 이던 토큰. CLI 와 에이전트가 갑자기 멈추지 않게 90일 동안 더 받는다. 1.0.0 에서 이 파일째 지운다.
 *
 * 토큰 테이블이 아니라 `meta` 에 둔다. 만료일을 넣을 열을 더하면 0.2.x 의 `migrate` 가 모르는 마이그레이션을 보고 멈춰,
 * 되돌릴 때 평소처럼 배포할 수 없다. 해시는 0.2.x 가 뜰 때마다 `meta` 에 적어 둔 것을 쓴다. 환경 변수는 읽지 않는다.
 */
type Db = Kysely<ServerDatabase>

const DAYS = 90
/** 0.2.x 가 적는다. 새 버전은 읽기만 한다. */
const SOURCE = 'admin_token_hash'
/** 이 파일이 `meta` 에 쓰는 키의 앞부분. */
export const KEY_PREFIX = 'previous_admin_token.'
const KEYS = {
  hash: `${KEY_PREFIX}hash`,
  createdAt: `${KEY_PREFIX}created_at`,
  expiresAt: `${KEY_PREFIX}expires_at`,
  lastUsedAt: `${KEY_PREFIX}last_used_at`,
  revokedAt: `${KEY_PREFIX}revoked_at`,
} as const

/** 토큰 목록에서의 id. 나머지 토큰은 UUID 다. */
export const PREVIOUS_ADMIN_TOKEN_ID = 'previous-admin-token'

export type PreviousAdminToken = { createdAt: string; expiresAt: string; lastUsedAt: string | null }

/**
 * `migrate` 가 부른다. 옛 서버가 쓰던 해시를 옮기고 만료일을 정한다. 옮길 것이 없으면 undefined.
 * 만료일은 처음 한 번만 정한다. 0.2.x 로 되돌린 동안 토큰을 바꿨으면 새 해시를 받되 만료일은 그대로다.
 */
export async function carryOver(db: Db, now: Date = new Date()): Promise<{ expiresAt: string; isNew: boolean } | undefined> {
  return db.transaction().execute(async (trx) => {
    const rows = await trx.selectFrom('meta').selectAll().where('key', 'in', [SOURCE, KEYS.hash, KEYS.expiresAt]).execute()
    const value = new Map(rows.map((r) => [r.key, r.value]))
    const hash = value.get(SOURCE)
    if (!hash) return undefined
    const kept = value.get(KEYS.expiresAt)
    const expiresAt = kept ?? new Date(now.getTime() + DAYS * 86_400_000).toISOString()
    if (value.get(KEYS.hash) !== hash) {
      // 다른 토큰이다. 옛 것의 사용과 폐기는 새 것과 상관없다.
      await trx.deleteFrom('meta').where('key', 'in', [KEYS.hash, KEYS.lastUsedAt, KEYS.revokedAt]).execute()
      const fresh = kept ? [] : [KEYS.createdAt, KEYS.expiresAt]
      const values = { [KEYS.hash]: hash, [KEYS.createdAt]: now.toISOString(), [KEYS.expiresAt]: expiresAt }
      await trx
        .insertInto('meta')
        .values([KEYS.hash, ...fresh].map((key) => ({ key, value: values[key]! })))
        .execute()
    }
    return { expiresAt, isNew: kept === undefined }
  })
}

type Stored = PreviousAdminToken & { hash: string }

async function read(db: Db): Promise<Stored | undefined> {
  const rows = await db.selectFrom('meta').selectAll().where('key', 'in', Object.values(KEYS)).execute()
  const value = new Map(rows.map((r) => [r.key, r.value]))
  const [hash, createdAt, expiresAt] = [KEYS.hash, KEYS.createdAt, KEYS.expiresAt].map((k) => value.get(k))
  if (!hash || !createdAt || !expiresAt || value.has(KEYS.revokedAt)) return undefined
  return { hash, createdAt, expiresAt, lastUsedAt: value.get(KEYS.lastUsedAt) ?? null }
}

/** 폐기하지 않은 것. 만료됐어도 준다. 목록에서 왜 끊겼는지 볼 수 있어야 한다. */
export async function get(db: Db): Promise<PreviousAdminToken | undefined> {
  const stored = await read(db)
  if (!stored) return undefined
  const { hash: _, ...rest } = stored
  return rest
}

/** 맞지만 기한이 지났으면 `expired` 다. 토큰을 가진 사람에게만 만료를 알린다. */
export type Verdict = 'ok' | 'expired' | 'no'

function judge(stored: Stored | undefined, token: string, now: Date): Verdict {
  // 해시끼리 비교하므로 걸린 시간으로 알아낼 수 있는 것은 해시의 앞부분뿐이다. 거기에 맞는 토큰을 만들 수는 없다.
  if (!stored || stored.hash !== createHash('sha256').update(token).digest('hex')) return 'no'
  return new Date(stored.expiresAt) <= now ? 'expired' : 'ok'
}

/** `token` 이 그 토큰인지만 본다. 쓴 것으로 적지 않는다. */
export const check = async (db: Db, token: string, now: Date = new Date()): Promise<Verdict> => judge(await read(db), token, now)

/** 그 토큰으로 온 요청이다. 맞으면 마지막 사용 시각을 남긴다. 요청마다 쓰지 않도록 같은 분이면 건너뛴다. */
export async function use(db: Db, token: string, now: Date = new Date()): Promise<Verdict> {
  const stored = await read(db)
  const verdict = judge(stored, token, now)
  const at = now.toISOString()
  if (verdict === 'ok' && stored?.lastUsedAt?.slice(0, 16) !== at.slice(0, 16)) {
    await db
      .insertInto('meta')
      .values({ key: KEYS.lastUsedAt, value: at })
      .onConflict((c) => c.column('key').doUpdateSet({ value: at }))
      .execute()
  }
  return verdict
}

/** 폐기했으면 true. 없거나 이미 폐기했으면 false. */
export async function revoke(db: Db, now: Date = new Date()): Promise<boolean> {
  if (!(await read(db))) return false
  const query = db
    .insertInto('meta')
    .values({ key: KEYS.revokedAt, value: now.toISOString() })
    .onConflict((c) => c.column('key').doNothing())
  return ((await query.executeTakeFirst()).numInsertedOrUpdatedRows ?? 0n) > 0n
}
