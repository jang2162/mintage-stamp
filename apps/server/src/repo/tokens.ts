import type { Db } from '../db.ts'

export type Scope = 'read' | 'push' | 'admin'

export type TokenRow = {
  id: string
  name: string
  scope: Scope
  hash: string
  createdAt: string
  revokedAt: string | null
}

type Raw = {
  id: string
  name: string
  scope: Scope
  hash: string
  created_at: string
  revoked_at: string | null
}

const map = (r: Raw): TokenRow => ({
  id: r.id,
  name: r.name,
  scope: r.scope,
  hash: r.hash,
  createdAt: r.created_at,
  revokedAt: r.revoked_at,
})

/** hash 는 토큰 원문의 sha256Hex. 원문은 저장하지 않는다. */
export function put(db: Db, t: { id: string; name: string; scope: Scope; hash: string }): void {
  db.prepare('INSERT INTO tokens (id, name, scope, hash, created_at) VALUES (?, ?, ?, ?, ?)').run(
    t.id,
    t.name,
    t.scope,
    t.hash,
    new Date().toISOString(),
  )
}

/** 폐기되지 않은 토큰만 찾는다. */
export function findActiveByHash(db: Db, hash: string): TokenRow | undefined {
  const r = db.prepare('SELECT * FROM tokens WHERE hash = ? AND revoked_at IS NULL').get(hash)
  return r ? map(r as Raw) : undefined
}

export function list(db: Db): TokenRow[] {
  return (db.prepare('SELECT * FROM tokens ORDER BY created_at, id').all() as Raw[]).map(map)
}

export function revoke(db: Db, id: string): boolean {
  return (
    Number(db.prepare('UPDATE tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').run(new Date().toISOString(), id).changes) > 0
  )
}
