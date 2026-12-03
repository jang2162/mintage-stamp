import { createHash } from 'node:crypto'
import type { Db } from '../db.ts'

/** 세션 id 원문은 저장하지 않는다. 쿠키 값의 sha256(hex) 로만 찾는다. */
export const sha256Session = (id: string): string => createHash('sha256').update(id).digest('hex')

export function create(db: Db, idHash: string, createdAt: Date, expiresAt: Date): void {
  db.prepare('INSERT INTO sessions (id_hash, created_at, expires_at) VALUES (?, ?, ?)').run(
    idHash,
    createdAt.toISOString(),
    expiresAt.toISOString(),
  )
}

/** 만료되지 않은 세션이 있는지 본다. 만료된 행은 이때 함께 지운다(따로 도는 정리 작업이 없다). */
export function isValid(db: Db, idHash: string, now: Date = new Date()): boolean {
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now.toISOString())
  return db.prepare('SELECT 1 FROM sessions WHERE id_hash = ?').get(idHash) !== undefined
}

export function remove(db: Db, idHash: string): void {
  db.prepare('DELETE FROM sessions WHERE id_hash = ?').run(idHash)
}

/**
 * 관리 토큰이 지난 기동 때와 다르면 모든 세션을 지우고 새 해시를 남긴다.
 * 첫 기동(저장값 없음)도 「다름」으로 본다 — 지울 세션이 없으니 결과는 같다.
 */
export function rotateSessionsIfAdminChanged(db: Db, adminToken: string): void {
  const hash = createHash('sha256').update(adminToken).digest('hex')
  const row = db.prepare("SELECT value FROM meta WHERE key = 'admin_token_hash'").get() as { value: string } | undefined
  if (row?.value === hash) return
  db.exec('BEGIN')
  try {
    db.exec('DELETE FROM sessions')
    db.prepare("INSERT INTO meta (key, value) VALUES ('admin_token_hash', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(
      hash,
    )
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}
