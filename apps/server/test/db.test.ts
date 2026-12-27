import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { openDb } from '../src/db.ts'
import { lockServer } from '../src/server-lock.ts'
import { claimNextJob, requeueOrphanJobs } from '../src/system.ts'
import { appPg, onDb, rows, serverDb, superPool, testDb } from './pg.ts'
import * as repo from './repo.ts'

const jobs = onDb(repo.jobs)
const projects = onDb(repo.projects)
const sources = onDb(repo.sources)
const { sessions } = repo

describe('openDb', () => {
  it('refuses a database that was never migrated and says what to run', async () => {
    const { ownerUrl } = await testDb('roles', { migrated: false })
    const config = { DATABASE_URL: ownerUrl, DATABASE_POOL_MAX: 2, MIGRATE_ON_START: false, dataDir: '/nonexistent' }
    await expect(openDb(config)).rejects.toThrow(/migrate/)
  })
})

describe('sources', () => {
  it('sources latest version per slot/locale', async () => {
    const db = await serverDb()
    await projects.ensure(db, 'p')
    await sources.put(db, { project: 'p', slot: 'logo', locale: '*', hash: 'h1', contentType: 'image/png', size: 0 })
    await sources.put(db, { project: 'p', slot: 'logo', locale: '*', hash: 'h2', contentType: 'image/png', size: 0 })
    await sources.put(db, { project: 'p', slot: 'logo', locale: 'ko', hash: 'h3', contentType: 'image/svg+xml', size: 0 })
    const latest = await sources.latest(db, 'p')
    expect(latest).toHaveLength(2)
    const base = latest.find((s) => s.locale === '*')
    expect(base).toMatchObject({ version: 2, hash: 'h2' })
    expect(latest.find((s) => s.locale === 'ko')).toMatchObject({ version: 1, hash: 'h3' })
  })
})

describe('jobs', () => {
  it('requeues running jobs after restart', async () => {
    const db = await serverDb()
    await projects.ensure(db, 'p')
    const a = await jobs.enqueue(db, 'p', 'o1', 'f1')
    expect((await claimNextJob(db.pg, db.mode))?.id).toBe(a.id)
    expect((await jobs.get(db, a.id))?.status).toBe('running')
    expect(await requeueOrphanJobs(db.pg, db.mode, [])).toBe(1)
    expect(await jobs.get(db, a.id)).toMatchObject({ status: 'queued', attempts: 1 })
  })

  it('leaves a job that started after the given time alone', async () => {
    const db = await serverDb()
    await projects.ensure(db, 'p')
    const a = await jobs.enqueue(db, 'p', 'o1', 'f1')
    await claimNextJob(db.pg, db.mode)
    expect(await requeueOrphanJobs(db.pg, db.mode, [], new Date(Date.now() - 60_000))).toBe(0)
    await rows(db, `UPDATE jobs SET started_at = now() - interval '2 minutes'`)
    expect(await requeueOrphanJobs(db.pg, db.mode, [a.id], new Date(Date.now() - 60_000))).toBe(0)
    expect(await requeueOrphanJobs(db.pg, db.mode, [], new Date(Date.now() - 60_000))).toBe(1)
  })
})

it('sessions belong to the server, not to an organization', async () => {
  const { server: db } = await serverDb()
  const now = new Date()
  const later = new Date(now.getTime() + 60_000)
  await sessions.rotateSessionsIfAdminChanged(db, 'first')
  await sessions.create(db, 'live', now, later)
  await sessions.create(db, 'dead', now, now)
  await sessions.create(db, 'dead too', now, now)
  const valid = [await sessions.isValid(db, 'live'), await sessions.isValid(db, 'dead'), await sessions.isValid(db, 'none')]
  expect(valid).toEqual([true, false, false])
  await sessions.removeExpired(db)
  expect(await db.selectFrom('sessions').select('id_hash').execute()).toEqual([{ id_hash: 'live' }])
  await sessions.rotateSessionsIfAdminChanged(db, 'first')
  expect(await sessions.isValid(db, 'live')).toBe(true)
  await sessions.rotateSessionsIfAdminChanged(db, 'second')
  expect(await sessions.isValid(db, 'live')).toBe(false)
  await sessions.create(db, 'again', now, later)
  await sessions.remove(db, 'again')
  expect(await sessions.isValid(db, 'again')).toBe(false)
})

describe('server lock', () => {
  it('a second server waits, then gives up and says why', async () => {
    const target = await testDb()
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const other = appPg(target)
    const first = await lockServer(appPg(target))
    expect(first.held).toBe(true)
    await expect(lockServer(other, 200)).rejects.toThrow('같은 DB를 쓰는 서버가 이미 실행 중입니다')

    const waiting = lockServer(other, 10_000)
    await vi.waitFor(() => expect(log).toHaveBeenCalledWith('[server] 이전 서버가 종료되기를 기다립니다'), { timeout: 5_000 })
    await first.release()
    const second = await waiting
    expect(second.held).toBe(true)
    await second.release()
    log.mockRestore()
  })

  it('0.2.1 and this version keep each other out', async () => {
    const target = await testDb()
    // 0.2.1 이 잠글 때 보내던 질의 그대로다.
    const old = await appPg(target).pool.connect()
    const tryOld = async () => (await old.query('SELECT pg_try_advisory_lock($1) AS ok', [57020261226])).rows[0].ok
    onTestFinished(() => old.release(true))
    expect(await tryOld()).toBe(true)
    await expect(lockServer(appPg(target), 200)).rejects.toThrow('같은 DB를 쓰는 서버가 이미 실행 중입니다')

    await old.query('SELECT pg_advisory_unlock($1)', [57020261226])
    const lock = await lockServer(appPg(target), 200)
    expect(await tryOld()).toBe(false)
    await lock.release()
    expect(await tryOld()).toBe(true)
  })

  it('reports a lost connection as not held and takes the lock again', async () => {
    const target = await testDb()
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const lock = await lockServer(appPg(target))
    try {
      await superPool(target).query(
        `SELECT pg_terminate_backend(pid) FROM pg_locks WHERE locktype = 'advisory' AND granted
         AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`,
      )
      await vi.waitFor(() => expect(lock.held).toBe(false), { interval: 10, timeout: 3_000 })
      expect(errors).toHaveBeenCalled()
      await vi.waitFor(() => expect(lock.held).toBe(true), { interval: 50, timeout: 10_000 })
    } finally {
      await lock.release()
      vi.restoreAllMocks()
    }
  }, 20_000)
})
