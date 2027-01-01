import { describe, expect, it } from 'vitest'
import { sha256Token } from '../src/auth.ts'
import * as previous from '../src/repo/previous-admin-token.ts'
import { serverDb } from './pg.ts'
import type { Db } from '../src/db.ts'

const TOKEN = 'old-admin-token-0123456789abcdef0'
const NOW = new Date('2027-01-01T09:00:00.000Z')
const DAY = 86_400_000
const later = (days: number) => new Date(NOW.getTime() + days * DAY)

/** 0.2.x 는 뜰 때마다 이 줄을 지금의 토큰으로 맞춘다. */
const oldServerRan = (db: Db, token: string) =>
  db.server
    .insertInto('meta')
    .values({ key: 'admin_token_hash', value: sha256Token(token) })
    .onConflict((c) => c.column('key').doUpdateSet({ value: sha256Token(token) }))
    .execute()

async function carried(token = TOKEN) {
  const db = await serverDb()
  await oldServerRan(db, token)
  await previous.carryOver(db.server, NOW)
  return db
}

describe('the admin token of 0.2.x', () => {
  it('works for 90 days and then says it expired, to its holder only', async () => {
    const db = await carried()
    expect(await previous.use(db.server, TOKEN, NOW)).toBe('ok')
    expect(await previous.use(db.server, TOKEN, new Date(later(90).getTime() - 1))).toBe('ok')
    expect(await previous.use(db.server, TOKEN, later(90))).toBe('expired')
    for (const now of [NOW, later(90)]) expect(await previous.use(db.server, `${TOKEN}x`, now)).toBe('no')
    // 끊긴 까닭을 목록에서 볼 수 있다.
    expect(await previous.get(db.server)).toMatchObject({ expiresAt: later(90).toISOString() })
  })

  it('is not there on a new server', async () => {
    const db = await serverDb()
    expect(await previous.carryOver(db.server, NOW)).toBeUndefined()
    expect(await previous.get(db.server)).toBeUndefined()
    expect(await previous.use(db.server, '', NOW)).toBe('no')
    expect(await previous.revoke(db.server)).toBe(false)
  })

  it('keeps the first expiry however often migrate runs', async () => {
    const db = await carried()
    await previous.use(db.server, TOKEN, NOW)
    expect(await previous.carryOver(db.server, later(30))).toEqual({ expiresAt: later(90).toISOString(), isNew: false })
    expect(await previous.get(db.server)).toEqual({
      createdAt: NOW.toISOString(),
      expiresAt: later(90).toISOString(),
      lastUsedAt: NOW.toISOString(),
    })
  })

  it('follows a token changed while 0.2.x was back, without a longer life', async () => {
    const db = await carried()
    await previous.revoke(db.server)
    await oldServerRan(db, 'changed-during-the-rollback-0123456')
    await previous.carryOver(db.server, later(10))
    expect(await previous.use(db.server, TOKEN, later(10))).toBe('no')
    expect(await previous.use(db.server, 'changed-during-the-rollback-0123456', later(10))).toBe('ok')
    expect(await previous.use(db.server, 'changed-during-the-rollback-0123456', later(90))).toBe('expired')
  })

  it('stays revoked, also after 0.2.x ran again with the same token', async () => {
    const db = await carried()
    expect(await previous.revoke(db.server)).toBe(true)
    expect(await previous.revoke(db.server)).toBe(false)
    await oldServerRan(db, TOKEN)
    await previous.carryOver(db.server, later(1))
    expect(await previous.use(db.server, TOKEN, later(1))).toBe('no')
    expect(await previous.get(db.server)).toBeUndefined()
  })

  it('is not brought back by a use that was under way when it was revoked', async () => {
    const db = await carried()
    await Promise.all([previous.use(db.server, TOKEN, NOW), previous.revoke(db.server), previous.use(db.server, TOKEN, later(1))])
    expect(await previous.use(db.server, TOKEN, later(1))).toBe('no')
  })

  it('remembers its last use by the minute, and a mere check is not a use', async () => {
    const db = await carried()
    expect(await previous.check(db.server, TOKEN, NOW)).toBe('ok')
    expect((await previous.get(db.server))?.lastUsedAt).toBeNull()
    for (const second of ['09:00:10', '09:00:50', '09:01:00']) {
      await previous.use(db.server, TOKEN, new Date(`2027-01-01T${second}.000Z`))
    }
    expect((await previous.get(db.server))?.lastUsedAt).toBe('2027-01-01T09:01:00.000Z')
  })

  it('keeps no plain token', async () => {
    const db = await carried()
    await previous.use(db.server, TOKEN, NOW)
    expect(JSON.stringify(await db.server.selectFrom('meta').selectAll().execute())).not.toContain(TOKEN)
  })
})
