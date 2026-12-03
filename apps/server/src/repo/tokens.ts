import type { Db } from '../db.ts'

export type Scope = 'read' | 'push' | 'admin'

export type TokenRow = {
  id: string
  name: string
  scope: Scope
  /** null 이면 모든 프로젝트. */
  project: string | null
  hash: string
  createdAt: string
  revokedAt: string | null
  lastUsedAt: string | null
}

type Raw = {
  id: string
  name: string
  scope: Scope
  project: string | null
  hash: string
  created_at: string
  revoked_at: string | null
  last_used_at: string | null
}

const map = (r: Raw): TokenRow => ({
  id: r.id,
  name: r.name,
  scope: r.scope,
  project: r.project,
  hash: r.hash,
  createdAt: r.created_at,
  revokedAt: r.revoked_at,
  lastUsedAt: r.last_used_at,
})

/** hash 는 토큰 원문의 sha256Hex. 원문은 저장하지 않는다. */
export function put(db: Db, t: { id: string; name: string; scope: Scope; project: string | null; hash: string }): TokenRow {
  const createdAt = new Date().toISOString()
  db.prepare('INSERT INTO tokens (id, name, scope, project, hash, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
    t.id,
    t.name,
    t.scope,
    t.project,
    t.hash,
    createdAt,
  )
  return { ...t, createdAt, revokedAt: null, lastUsedAt: null }
}

/** 폐기되지 않은 토큰만 찾는다. */
export function findActiveByHash(db: Db, hash: string): TokenRow | undefined {
  const r = db.prepare('SELECT * FROM tokens WHERE hash = ? AND revoked_at IS NULL').get(hash)
  return r ? map(r as Raw) : undefined
}

/** 폐기되지 않은 토큰. 목록 화면은 폐기한 토큰을 보이지 않는다. */
export function listActive(db: Db): TokenRow[] {
  return (db.prepare('SELECT * FROM tokens WHERE revoked_at IS NULL ORDER BY created_at, id').all() as Raw[]).map(map)
}

export function revoke(db: Db, id: string): boolean {
  return (
    Number(db.prepare('UPDATE tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').run(new Date().toISOString(), id).changes) > 0
  )
}

/**
 * 마지막 사용 시각을 남긴다. 요청마다 쓰지 않도록 저장값과 같은 분(ISO 문자열의 앞 16자)이면 건너뛴다.
 * 분 경계는 UTC 기준이다.
 */
export function touch(db: Db, row: TokenRow, now: Date = new Date()): void {
  const iso = now.toISOString()
  if (row.lastUsedAt?.slice(0, 16) === iso.slice(0, 16)) return
  db.prepare('UPDATE tokens SET last_used_at = ? WHERE id = ?').run(iso, row.id)
}
