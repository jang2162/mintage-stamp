import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { openDb } from '../src/db.ts'
import * as projects from '../src/repo/projects.ts'
import * as sources from '../src/repo/sources.ts'

function version(db: ReturnType<typeof openDb>): number {
  return (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
}

describe('openDb', () => {
  it('schema applies once', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'mintage-db-')), 'a.sqlite')
    const first = openDb(file)
    expect(version(first)).toBe(1)
    first.close()
    const second = openDb(file)
    expect(version(second)).toBe(1)
    expect((second.prepare('PRAGMA foreign_keys').get() as { foreign_keys: number }).foreign_keys).toBe(1)
    second.close()
  })

  it('accepts :memory:', () => {
    expect(version(openDb(':memory:'))).toBe(1)
  })
})

describe('sources', () => {
  it('sources latest version per slot/locale', () => {
    const db = openDb(':memory:')
    projects.ensure(db, 'p')
    sources.put(db, { project: 'p', slot: 'logo', locale: '*', hash: 'h1', contentType: 'image/png', size: 0 })
    sources.put(db, { project: 'p', slot: 'logo', locale: '*', hash: 'h2', contentType: 'image/png', size: 0 })
    sources.put(db, { project: 'p', slot: 'logo', locale: 'ko', hash: 'h3', contentType: 'image/svg+xml', size: 0 })
    const latest = sources.latest(db, 'p')
    expect(latest).toHaveLength(2)
    const base = latest.find((s) => s.locale === '*')
    expect(base).toMatchObject({ version: 2, hash: 'h2' })
    expect(latest.find((s) => s.locale === 'ko')).toMatchObject({ version: 1, hash: 'h3' })
  })
})

describe('jobs', () => {
  it('requeues running jobs after restart', async () => {
    const jobs = await import('../src/repo/jobs.ts')
    const db = openDb(':memory:')
    const a = jobs.enqueue(db, 'p', 'o1', 'f1')
    expect(jobs.claimNext(db)?.id).toBe(a.id)
    expect(jobs.get(db, a.id)?.status).toBe('running')
    expect(jobs.requeueRunning(db)).toBe(1)
    expect(jobs.get(db, a.id)).toMatchObject({ status: 'queued', attempts: 1 })
  })
})
