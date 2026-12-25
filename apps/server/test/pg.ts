import { randomBytes } from 'node:crypto'
import { createTestPool } from '@sillplate/testing'
import type pg from 'pg'
import { inject, onTestFinished } from 'vitest'
import { openPg, openPgForMigration } from '../src/pg/client.ts'
import type { Pg } from '../src/pg/client.ts'

export type Mode = 'roles' | 'single'
export const MODES: Mode[] = ['roles', 'single']

export type TestDb = {
  mode: Mode
  /** `migrate` 가 쓰는 로그인. roles 는 슈퍼유저, single 은 테이블의 소유자다. */
  ownerUrl: string
  /** 서버가 쓰는 로그인. roles 는 `withTenant` 를 빠뜨리면 권한 오류가 난다. */
  appUrl: string
}

const url = (base: string, database: string, login?: string): string => {
  const next = new URL(base)
  next.pathname = `/${database}`
  if (login) next.username = next.password = login
  return next.toString()
}

/** 시험 하나가 쓰고 버리는 DB. `migrated: false` 면 아무것도 적용하지 않은 빈 DB 다. */
export async function testDb(mode: Mode = 'roles', opts: { migrated?: boolean } = {}): Promise<TestDb> {
  const { adminUrl, templates, appRole, singleRole } = inject('pg')
  const name = `${templates.roles.replace(/_roles$/, '')}_t${randomBytes(6).toString('hex')}`
  const admin = createTestPool({ connectionString: adminUrl, max: 1 })
  const template = opts.migrated === false ? 'template0' : templates[mode]
  await admin.query(`CREATE DATABASE ${name} TEMPLATE ${template}${mode === 'single' ? ` OWNER ${singleRole}` : ''}`)
  onTestFinished(async () => {
    await admin.query(`DROP DATABASE ${name} WITH (FORCE)`)
    await admin.end()
  })
  if (mode === 'single') {
    const own = url(adminUrl, name, singleRole)
    return { mode, ownerUrl: own, appUrl: own }
  }
  return { mode, ownerUrl: url(adminUrl, name), appUrl: url(adminUrl, name, appRole) }
}

const closing = <T extends { close(): Promise<void> }>(handle: T): T => {
  onTestFinished(() => handle.close())
  return handle
}

/** 서버가 쓰는 것과 같은 풀. */
export const appPg = (db: TestDb): Pg => closing(openPg({ DATABASE_URL: db.appUrl, DATABASE_POOL_MAX: 5, dataDir: '/nonexistent' }))

/** `migrate` 가 쓰는 것과 같은 풀. */
export const ownerPg = (db: TestDb, dataDir = '/nonexistent'): Pg =>
  closing(openPgForMigration({ DATABASE_URL: db.ownerUrl, DATABASE_POOL_MAX: 5, dataDir }))

/** 슈퍼유저 풀. RLS 와 권한을 모두 무시하므로 준비와 확인에만 쓴다. */
export function superPool(db: TestDb): pg.Pool {
  const pool = createTestPool({ connectionString: url(inject('pg').adminUrl, new URL(db.ownerUrl).pathname.slice(1)), max: 2 })
  onTestFinished(() => pool.end())
  return pool
}
