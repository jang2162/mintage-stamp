import { join } from 'node:path'
import { DEFAULT_ORG_ID } from '@sillplate/config'
import { describe, expect, it, onTestFinished } from 'vitest'
import { openDb } from '../src/db.ts'
import type { Db } from '../src/db.ts'
import { migrate } from '../src/pg/migrate.ts'
import * as old from './repo-old.ts'
import * as pg from './repo-pg.ts'
import { tenantOf } from '../src/tenant.ts'
import type { Tenant } from '../src/tenant.ts'
import { fixtureDir } from './fixture-data.ts'
import { appPg, MODES, ownerPg, testDb } from './pg.ts'
import type { Mode } from './pg.ts'

/**
 * 같은 자료에서 옛 저장 계층(SQLite)과 새 저장 계층(PostgreSQL)이 같은 답을 내는지 본다. 목록의 순서까지 같아야 한다.
 * 서버를 PostgreSQL 로 바꾸며 옛 저장 계층을 지울 때 이 시험도 함께 지운다.
 */
async function both(variant: 'clean' | 'killed', mode: Mode): Promise<{ db: Db; tenant: Tenant }> {
  const target = await testDb(mode)
  const imported = fixtureDir(variant)
  await migrate(ownerPg(target, imported), imported, () => undefined)
  const db = openDb(join(fixtureDir(variant), 'mintage.sqlite'))
  onTestFinished(() => db.close())
  return { db, tenant: tenantOf(appPg(target), mode, DEFAULT_ORG_ID) }
}

const PROJECTS = ['tote-notes', 'tote', 'tote0', 'nope']
const entries = <V>(map: Map<string, V>): [string, V][] => [...map].sort(([a], [b]) => (a < b ? -1 : 1))

describe.each(MODES)('reads (%s)', (mode) => {
  it.each(['clean', 'killed'] as const)('%s', async (variant) => {
    const { db, tenant } = await both(variant, mode)
    await tenant.run(async (t) => {
      let compared = 0
      const same = async (actual: Promise<unknown>, expected: unknown, what: string) => {
        expect(await actual, what).toEqual(expected)
        compared++
      }
      await same(pg.projects.list(t), old.projects.list(db), 'projects.list')
      await same(pg.projects.summaries(t), old.projects.summaries(db), 'projects.summaries')
      await same(pg.fonts.list(t), old.fonts.list(db), 'fonts.list')
      await same(pg.presets.list(t), old.presets.list(db), 'presets.list')
      await same(pg.presets.usersByPreset(t).then(entries), entries(old.presets.usersByPreset(db)), 'presets.usersByPreset')
      await same(pg.presets.usedBy(t, 'custom/card'), old.presets.usedBy(db, 'custom/card'), 'presets.usedBy')
      await same(
        pg.presets.presetRegistry(t).then((r) => r.list()),
        old.presets.presetRegistry(db).list(),
        'presets.registry',
      )
      for (const name of ['card', 'Unused_x', 'nope']) await same(pg.presets.get(t, name), old.presets.get(db, name), `presets.get ${name}`)
      await same(pg.tokens.listActive(t), old.tokens.listActive(db), 'tokens.listActive')
      for (const { hash } of db.prepare('SELECT hash FROM tokens').all() as { hash: string }[]) {
        await same(pg.tokens.findActiveByHash(t, hash), old.tokens.findActiveByHash(db, hash), 'tokens.findActiveByHash')
      }
      const hashes = (
        db
          .prepare(
            `SELECT hash FROM sources UNION SELECT hash FROM template_versions UNION SELECT hash FROM assets UNION SELECT hash FROM fonts
             UNION SELECT json_extract(f.value, '$.hash') FROM outputs, json_each(files_json) f`,
          )
          .all() as { hash: string }[]
      ).map((r) => r.hash)
      for (const p of PROJECTS) {
        await same(pg.projects.exists(t, p), old.projects.exists(db, p), `exists ${p}`)
        await same(pg.projects.detail(t, p), old.projects.detail(db, p), `detail ${p}`)
        await same(pg.assets.list(t, p), old.assets.list(db, p), `assets ${p}`)
        await same(pg.assets.hashes(t, p), old.assets.hashes(db, p), `asset hashes ${p}`)
        await same(pg.configs.current(t, p), old.configs.current(db, p), `config ${p}`)
        await same(pg.configs.list(t, p), old.configs.list(db, p), `config versions ${p}`)
        for (const v of [1, 2, 9]) await same(pg.configs.get(t, p, v), old.configs.get(db, p, v), `config ${p} v${v}`)
        await same(pg.outputs.list(t, p), old.outputs.list(db, p), `outputs ${p}`)
        for (const o of old.outputs.list(db, p)) {
          await same(pg.outputs.get(t, p, o.id), o, `output ${o.id}`)
          await same(pg.jobs.hasActive(t, p, o.id, o.fingerprint), old.jobs.hasActive(db, p, o.id, o.fingerprint), `active ${o.id}`)
        }
        await same(pg.sources.latest(t, p), old.sources.latest(db, p), `sources ${p}`)
        for (const slot of ['logo', 'Logo.alt', 'nope']) {
          await same(pg.sources.versions(t, p, slot), old.sources.versions(db, p, slot), `source versions ${p} ${slot}`)
        }
        await same(pg.templates.list(t, p), old.templates.list(db, p), `templates ${p}`)
        for (const name of ['card', 'Card-b', 'nope']) {
          await same(pg.templates.get(t, p, name), old.templates.get(db, p, name), `template ${name}`)
          await same(pg.templates.getVersion(t, p, name, 2), old.templates.getVersion(db, p, name, 2), `template ${name} v2`)
          await same(pg.templates.versions(t, p, name), old.templates.versions(db, p, name), `template versions ${name}`)
        }
        for (const h of hashes) await same(pg.projects.blobContentType(t, p, h), old.projects.blobContentType(db, p, h), `blob ${p} ${h}`)
      }
      for (const { id } of db.prepare('SELECT id FROM jobs').all() as { id: number }[]) {
        await same(pg.jobs.get(t, id), old.jobs.get(db, id), `job ${id}`)
      }
      expect(compared).toBeGreaterThan(100)
    })
  })
})

it('writes leave the same rows', async () => {
  const { db, tenant } = await both('clean', 'roles')
  const id = '0193b2aa-0000-7000-8000-000000000001'
  const p = 'tote-notes'
  const output = { project: p, id: 'n/-/-/ko', keyJson: '{}', status: 'pending', fingerprint: 'f', filesJson: '[]', filesFingerprint: null }
  const row = { ...output, notesJson: '[]', error: null, expandedJson: '{"z":1,"a":2}' }
  const source = { project: p, slot: 'logo', locale: 'ko', hash: 'h', contentType: 'image/png', size: 3 }
  // 시각은 두 쪽이 다르므로 빼고 비교한다.
  const timeless = (value: unknown): unknown =>
    JSON.parse(
      JSON.stringify(value ?? null, (k, v: unknown) =>
        /^(createdAt|updatedAt|startedAt|finishedAt|lastUsedAt|revokedAt)$/.test(k) && v ? 'T' : v,
      ),
    )
  await tenant.run(async (t) => {
    const same = async (actual: Promise<unknown>, expected: unknown, what: string) =>
      expect(timeless(await actual), what).toEqual(timeless(expected))
    await same(pg.projects.ensure(t, 'new-one'), old.projects.ensure(db, 'new-one'), 'ensure')
    await same(pg.projects.ensure(t, 'new-one'), old.projects.ensure(db, 'new-one'), 'ensure twice')
    await same(pg.sources.put(t, source), old.sources.put(db, source), 'source next version')
    await same(pg.sources.put(t, { ...source, slot: 'x' }), old.sources.put(db, { ...source, slot: 'x' }), 'source first version')
    await same(pg.sources.removeSlot(t, p, 'logo-2'), old.sources.removeSlot(db, p, 'logo-2'), 'removeSlot')
    await same(pg.configs.insert(t, p, '{"b":1,"a":1}', null), old.configs.insert(db, p, '{"b":1,"a":1}', null), 'config')
    await same(pg.configs.insert(t, 'new-one', '{}', null), old.configs.insert(db, 'new-one', '{}', null), 'config first')
    await same(pg.templates.put(t, p, 'card', 'h'), old.templates.put(db, p, 'card', 'h'), 'template')
    await same(pg.templates.remove(t, p, 'Card-b'), old.templates.remove(db, p, 'Card-b'), 'template remove')
    const asset = { hash: 'h', contentType: 'image/png', size: 3 }
    await same(pg.assets.put(t, p, asset), old.assets.put(db, p, asset), 'asset')
    await same(pg.assets.put(t, p, asset), old.assets.put(db, p, asset), 'asset twice')
    for (const font of [
      { name: 'Inter', weight: 700, style: 'italic', hash: 'n' },
      { name: 'New', weight: 400, style: 'normal', hash: 'n' },
    ]) {
      await same(pg.fonts.put(t, font), old.fonts.put(db, font), 'font')
    }
    await same(pg.outputs.upsert(t, row), old.outputs.upsert(db, row), 'output insert')
    await same(
      pg.outputs.upsert(t, { ...row, status: 'failed', error: 'x' }),
      old.outputs.upsert(db, { ...row, status: 'failed', error: 'x' }),
      'output update',
    )
    const [a, b] = [await pg.jobs.enqueue(t, p, row.id, 'f'), old.jobs.enqueue(db, p, row.id, 'f')]
    expect(timeless(a)).toEqual(timeless(b))
    await same(pg.jobs.finishIf(t, a.id, 'running', 'done'), old.jobs.finishIf(db, b.id, 'running', 'done'), 'finish not running')
    await same(pg.jobs.supersedeQueued(t, p, row.id), old.jobs.supersedeQueued(db, p, row.id), 'supersede')
    await same(pg.jobs.get(t, a.id), old.jobs.get(db, b.id), 'job')
    await same(pg.presets.insert(t, 'card', '{}'), old.presets.insert(db, 'card', '{}'), 'preset exists')
    await same(pg.presets.update(t, 'card', '{"outputs":[]}', 1), old.presets.update(db, 'card', '{"outputs":[]}', 1), 'preset stale')
    await same(pg.presets.update(t, 'card', '{"outputs":[]}', 2), old.presets.update(db, 'card', '{"outputs":[]}', 2), 'preset')
    await same(pg.presets.remove(t, 'Unused_x', 9), old.presets.remove(db, 'Unused_x', 9), 'preset remove stale')
    await same(pg.presets.remove(t, 'Unused_x', 1), old.presets.remove(db, 'Unused_x', 1), 'preset remove')
    const token = { id, name: 'n', scope: 'read', project: 'new-one', hash: 'th' } as const
    await same(pg.tokens.put(t, token), old.tokens.put(db, token), 'token')
    const found = (await pg.tokens.findActiveByHash(t, 'th'))!
    await same(pg.tokens.touch(t, found), old.tokens.touch(db, found), 'touch')
    await same(pg.tokens.findActiveByHash(t, 'th'), old.tokens.findActiveByHash(db, 'th'), 'touched')
    for (const target of [id, id, 'nope']) await same(pg.tokens.revoke(t, target), old.tokens.revoke(db, target), `revoke ${target}`)
    await same(pg.projects.remove(t, 'tote'), old.projects.remove(db, 'tote'), 'remove project')

    await same(pg.projects.summaries(t), old.projects.summaries(db), 'summaries')
    await same(pg.sources.latest(t, p), old.sources.latest(db, p), 'sources')
    await same(pg.outputs.list(t, p), old.outputs.list(db, p), 'outputs')
    await same(pg.templates.versions(t, p, 'card'), old.templates.versions(db, p, 'card'), 'template versions')
    await same(pg.fonts.list(t), old.fonts.list(db), 'fonts')
    await same(pg.presets.list(t), old.presets.list(db), 'presets')
    await same(pg.tokens.listActive(t), old.tokens.listActive(db), 'tokens')
    await same(pg.projects.detail(t, p), old.projects.detail(db, p), 'detail')
  })
})

it('sessions belong to the server, not to an organization', async () => {
  const { db } = appPg(await testDb())
  const now = new Date()
  const later = new Date(now.getTime() + 60_000)
  await pg.sessions.rotateSessionsIfAdminChanged(db, 'first')
  await pg.sessions.create(db, 'live', now, later)
  await pg.sessions.create(db, 'dead', now, now)
  expect([await pg.sessions.isValid(db, 'live'), await pg.sessions.isValid(db, 'dead'), await pg.sessions.isValid(db, 'none')]).toEqual([
    true,
    false,
    false,
  ])
  await pg.sessions.removeExpired(db)
  expect(await db.selectFrom('sessions').select('id_hash').execute()).toEqual([{ id_hash: 'live' }])
  await pg.sessions.rotateSessionsIfAdminChanged(db, 'first')
  expect(await pg.sessions.isValid(db, 'live')).toBe(true)
  await pg.sessions.rotateSessionsIfAdminChanged(db, 'second')
  expect(await pg.sessions.isValid(db, 'live')).toBe(false)
  await pg.sessions.create(db, 'again', now, later)
  await pg.sessions.remove(db, 'again')
  expect(await pg.sessions.isValid(db, 'again')).toBe(false)
})
