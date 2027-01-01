import { randomBytes } from 'node:crypto'
import { adoptInstance } from '@sillplate/auth'
import { createTestPool } from '@sillplate/testing'
import { DEFAULT_ORG_ID } from '@sillplate/config'
import { types } from 'pg'
import type pg from 'pg'
import { inject, onTestFinished } from 'vitest'
import { sha256Token } from '../src/auth.ts'
import { openDb } from '../src/db.ts'
import type { Db } from '../src/db.ts'
import { openPg, openPgForMigration } from '../src/pg/client.ts'
import type { Pg } from '../src/pg/client.ts'
import { carryOver } from '../src/repo/previous-admin-token.ts'
import type { OrgTx } from '../src/tenant.ts'
// `inject('pg')` 의 타입이 여기에 선언돼 있다. CLI 의 시험도 이 파일만 부르면 된다.
import type {} from './global-setup.ts'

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

type DbOptions = {
  /** false 면 아무것도 적용하지 않은 빈 DB 다. */
  migrated?: boolean
  /**
   * 0.2.x 를 쓰다가 막 올린 서버로 만든다. 값은 그때의 `MINTAGE_ADMIN_TOKEN` 이고, 계정이 없어도 이것으로 모든 일을 할 수 있다.
   * 주지 않으면 새로 설치한 서버라 첫 설정을 마칠 때까지 API 가 모두 401 이다.
   */
  admin?: string
}

async function asUpgraded(ownerUrl: string, token: string): Promise<void> {
  const pg = openPgForMigration({ DATABASE_URL: ownerUrl, DATABASE_POOL_MAX: 2, MIGRATE_ON_START: false, dataDir: '/nonexistent' })
  try {
    await pg.db
      .insertInto('meta')
      .values({ key: 'admin_token_hash', value: sha256Token(token) })
      .execute()
    await carryOver(pg.db)
    await adoptInstance(pg.pool)
  } finally {
    await pg.close()
  }
}

/** 쓰고 버리는 DB. 부르는 쪽이 `drop` 으로 치운다. */
export async function createTestDb(mode: Mode = 'roles', opts: DbOptions = {}): Promise<TestDb & { drop(): Promise<void> }> {
  const { adminUrl, templates, appRole, singleRole } = inject('pg')
  const name = `${templates.roles.replace(/_roles$/, '')}_t${randomBytes(6).toString('hex')}`
  const admin = createTestPool({ connectionString: adminUrl, max: 1 })
  const template = opts.migrated === false ? 'template0' : templates[mode]
  await admin.query(`CREATE DATABASE ${name} TEMPLATE ${template}${mode === 'single' ? ` OWNER ${singleRole}` : ''}`)
  const drop = async () => {
    await admin.query(`DROP DATABASE ${name} WITH (FORCE)`)
    await admin.end()
  }
  const own = mode === 'single' ? url(adminUrl, name, singleRole) : url(adminUrl, name)
  if (opts.admin !== undefined) await asUpgraded(own, opts.admin)
  return { mode, ownerUrl: own, appUrl: mode === 'single' ? own : url(adminUrl, name, appRole), drop }
}

/** 시험 하나가 쓰고 버리는 DB. 시험이 끝나면 저절로 치운다. */
export async function testDb(mode: Mode = 'roles', opts: DbOptions = {}): Promise<TestDb> {
  const { drop, ...db } = await createTestDb(mode, opts)
  onTestFinished(drop)
  return db
}

const closing = <T extends { close(): Promise<void> }>(handle: T): T => {
  onTestFinished(() => handle.close())
  return handle
}

/** 서버가 쓰는 것과 같은 풀. */
export const appPg = (db: TestDb): Pg =>
  closing(openPg({ DATABASE_URL: db.appUrl, DATABASE_POOL_MAX: 5, MIGRATE_ON_START: false, dataDir: '/nonexistent' }))

/** `migrate` 가 쓰는 것과 같은 풀. */
export const ownerPg = (db: TestDb, dataDir = '/nonexistent'): Pg =>
  closing(openPgForMigration({ DATABASE_URL: db.ownerUrl, DATABASE_POOL_MAX: 5, MIGRATE_ON_START: false, dataDir }))

/** 슈퍼유저 풀. RLS 와 권한을 모두 무시하므로 준비와 확인에만 쓴다. */
export function superPool(db: TestDb): pg.Pool {
  const pool = createTestPool({ connectionString: url(inject('pg').adminUrl, new URL(db.ownerUrl).pathname.slice(1)), max: 2 })
  onTestFinished(() => pool.end())
  return pool
}

const supers = new WeakMap<Db, pg.Pool>()

/** 서버가 쓰는 DB 를 앱 로그인으로 연다. 시험이 끝나면 저절로 치운다. */
export async function serverDb(opts: { admin?: string } = {}): Promise<Db> {
  const target = await testDb('roles', opts)
  const pool = superPool(target)
  const db = closing(await openDb({ DATABASE_URL: target.appUrl, DATABASE_POOL_MAX: 5, MIGRATE_ON_START: false, dataDir: '/nonexistent' }))
  supers.set(db, pool)
  return db
}

const INT8 = 20
const TIMESTAMPTZ = 1184

/** 준비와 확인에 쓰는 SQL. 슈퍼유저로 돌고, 자리표시는 `?` 다. 큰 정수는 number, 시각은 ISO 문자열로 받는다. */
export async function rows<T>(db: Db, sql: string, params: unknown[] = []): Promise<T[]> {
  const pool = supers.get(db)
  if (!pool) throw new Error('serverDb 로 연 DB 가 아니다')
  let n = 0
  const parsers = new Map<number, (v: string) => unknown>([
    [INT8, Number],
    [TIMESTAMPTZ, (v) => new Date(v).toISOString()],
  ])
  const getTypeParser = ((oid: number, format?: 'text') =>
    parsers.get(oid) ?? types.getTypeParser(oid, format)) as typeof types.getTypeParser
  const result = await pool.query({ text: sql.replace(/\?/g, () => `$${++n}`), values: params, types: { getTypeParser } })
  return result.rows as T[]
}

type OnDb<M> = {
  [K in keyof M]: M[K] extends (t: OrgTx, ...args: infer A) => infer R ? (db: Db, ...args: A) => Promise<Awaited<R>> : M[K]
}

/** 저장 계층의 모듈을 기본 조직의 트랜잭션 하나씩으로 부르게 바꾼다. */
export function onDb<M extends object>(module: M): OnDb<M> {
  const wrap = (fn: unknown) =>
    typeof fn === 'function'
      ? (db: Db, ...args: unknown[]) => db.tenant(DEFAULT_ORG_ID).run(async (t) => (fn as (...a: unknown[]) => unknown)(t, ...args))
      : fn
  return Object.fromEntries(Object.entries(module).map(([k, v]) => [k, wrap(v)])) as OnDb<M>
}
