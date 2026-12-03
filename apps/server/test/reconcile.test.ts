import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { builtinPresets, canonicalJson, sha256Hex } from '@mintage/core'
import type { PresetRegistry } from '@mintage/core'
import { beforeAll, describe, expect, it } from 'vitest'
import { BlobStore } from '../src/blobs.ts'
import { openDb } from '../src/db.ts'
import type { Db } from '../src/db.ts'
import { loadFontSet, projectTemplates, reconcile, reconcileAll, sourceIndex } from '../src/reconcile.ts'
import * as jobs from '../src/repo/jobs.ts'
import type { JobRow } from '../src/repo/jobs.ts'
import * as configs from '../src/repo/configs.ts'
import * as outputs from '../src/repo/outputs.ts'
import * as projects from '../src/repo/projects.ts'
import * as sources from '../src/repo/sources.ts'
import * as templates from '../src/repo/templates.ts'

const FIXTURES = new URL('../../../packages/core/test/fixtures/', import.meta.url)
const image = (name: string): Uint8Array => new Uint8Array(readFileSync(new URL(`images/${name}`, FIXTURES)))
const exampleConfig = (): Record<string, any> => JSON.parse(readFileSync(new URL('project-config.example.json', FIXTURES), 'utf8'))

const P = 'tote-notes'
// readme-banner 1(en) + favicon 1 + appstore 2 기기 × 2 장 × 2 언어
const TOTAL = 10

let fontHashes: string[]

type Env = { db: Db; blobs: BlobStore; deps: { db: Db; blobs: BlobStore; fontHashes: string[]; presets: PresetRegistry } }

function setup(config: Record<string, any> = exampleConfig()): Env {
  const db = openDb(':memory:')
  const blobs = new BlobStore(mkdtempSync(join(tmpdir(), 'mintage-reconcile-')))
  projects.ensure(db, P)
  const put = (slot: string, locale: string, file: string, contentType = 'image/png'): void => {
    sources.put(db, { project: P, slot, locale, hash: blobs.put(image(file)), contentType, size: 0 })
  }
  put('logo', '*', 'logo.svg', 'image/svg+xml')
  for (const locale of ['ko', 'en']) {
    put('screen-home', locale, 'screen-portrait.png')
    put('screen-list', locale, 'screen-portrait.png')
  }
  configs.insert(db, P, JSON.stringify(config), null)
  return { db, blobs, deps: { db, blobs, fontHashes, presets: builtinPresets } }
}

function jobsOf(db: Db): JobRow[] {
  return (db.prepare('SELECT id FROM jobs ORDER BY id').all() as { id: number }[]).map((r) => jobs.get(db, r.id)!)
}

/** 워커 대신: 대기 작업을 모두 꺼내 산출물을 done 으로 만든다. */
function completeAll(db: Db): void {
  for (let job = jobs.claimNext(db); job; job = jobs.claimNext(db)) {
    const o = outputs.get(db, job.project, job.outputId)!
    outputs.upsert(db, { ...o, status: 'done', fingerprint: job.fingerprint, filesFingerprint: job.fingerprint })
    jobs.finish(db, job.id, 'done')
  }
}

beforeAll(async () => {
  fontHashes = (await loadFontSet(openDb(':memory:'), new BlobStore(mkdtempSync(join(tmpdir(), 'mintage-fonts-'))))).hashes
})

describe('reconcile', () => {
  it('first reconcile queues every output', () => {
    const { db, deps } = setup()
    expect(reconcile(deps, P)).toEqual({ outputs: TOTAL, queued: TOTAL, unchanged: 0, failed: 0, removed: 0 })
    const rows = outputs.list(db, P)
    expect(rows).toHaveLength(TOTAL)
    expect(rows.every((o) => o.status === 'pending' && o.fingerprint !== '' && o.error === null)).toBe(true)
    const queued = jobsOf(db).filter((j) => j.status === 'queued')
    expect(queued).toHaveLength(TOTAL)
    expect(new Set(queued.map((j) => j.outputId))).toEqual(new Set(rows.map((o) => o.id)))
    for (const o of rows) expect(queued.find((j) => j.outputId === o.id)?.fingerprint).toBe(o.fingerprint)
  })

  it('second reconcile without changes queues nothing', () => {
    const { db, deps } = setup()
    reconcile(deps, P)
    completeAll(db)
    const before = jobsOf(db).length
    expect(reconcile(deps, P)).toEqual({ outputs: TOTAL, queued: 0, unchanged: TOTAL, failed: 0, removed: 0 })
    expect(jobsOf(db)).toHaveLength(before)
    expect(outputs.list(db, P).every((o) => o.status === 'done')).toBe(true)
  })

  it('changing one source requeues only its outputs', () => {
    const { db, blobs, deps } = setup()
    reconcile(deps, P)
    completeAll(db)
    const files = JSON.stringify([{ path: 'x.png', hash: 'h', contentType: 'image/png', size: 1 }])
    for (const o of outputs.list(db, P)) outputs.upsert(db, { ...o, filesJson: files })
    const oldFingerprint = new Map(outputs.list(db, P).map((o) => [o.id, o.fingerprint]))
    sources.put(db, {
      project: P,
      slot: 'screen-list',
      locale: 'en',
      hash: blobs.put(image('wide.png')),
      contentType: 'image/png',
      size: 0,
    })

    expect(reconcile(deps, P)).toEqual({ outputs: TOTAL, queued: 2, unchanged: TOTAL - 2, failed: 0, removed: 0 })
    const pending = outputs.list(db, P).filter((o) => o.status === 'pending')
    expect(pending.map((o) => o.id).sort()).toEqual(['appstore/list/ipad-13/en', 'appstore/list/iphone-6.9/en'])
    // 새로 만들어질 때까지 이전 파일은 그대로 둔다.
    // files 를 만든 지문도 옛 것 그대로다 — 새 지문과 짝지어 내보내지 않는다.
    for (const o of pending) {
      expect(o.filesJson).toBe(files)
      expect(o.filesFingerprint).toBe(oldFingerprint.get(o.id))
      expect(o.filesFingerprint).not.toBe(o.fingerprint)
    }
    expect(jobsOf(db).filter((j) => j.status === 'queued')).toHaveLength(2)
  })

  it('removed profile deletes outputs', () => {
    const { db, deps } = setup()
    reconcile(deps, P)
    const m = exampleConfig()
    delete m.profiles.appstore
    configs.insert(db, P, JSON.stringify(m), null)

    expect(reconcile(deps, P)).toEqual({ outputs: 2, queued: 2, unchanged: 0, failed: 0, removed: 8 })
    expect(outputs.list(db, P).map((o) => o.id)).toEqual(['favicon/-/-/-', 'readme-banner/-/-/en'])
    const appstoreJobs = jobsOf(db).filter((j) => j.outputId.startsWith('appstore/'))
    expect(appstoreJobs).toHaveLength(8)
    expect(appstoreJobs.every((j) => j.status === 'superseded')).toBe(true)
    // 남은 프로필은 같은 지문의 작업이 대기 중이라 다시 넣지 않고 queued 로 센다.
    expect(jobsOf(db).filter((j) => j.status === 'queued')).toHaveLength(2)
  })

  it('expansion error stored as failed', () => {
    const { db, deps } = setup()
    reconcile(deps, P)
    const m = exampleConfig()
    delete m.profiles.appstore.shots[0].vars.title.en
    configs.insert(db, P, JSON.stringify(m), null)

    expect(reconcile(deps, P)).toEqual({ outputs: TOTAL, queued: TOTAL - 2, unchanged: 0, failed: 2, removed: 0 })
    const failed = outputs.list(db, P).filter((o) => o.status === 'failed')
    expect(failed.map((o) => o.id).sort()).toEqual(['appstore/home/ipad-13/en', 'appstore/home/iphone-6.9/en'])
    for (const o of failed) {
      expect(o.error).toBe('변수 title 에 en 값이 없습니다')
      expect(o.filesJson).toBe('[]')
      expect(o.filesFingerprint).toBeNull()
      expect(o.fingerprint).toBe('')
    }
    // 먼저 넣었던 작업은 superseded, 새 작업은 없다.
    for (const o of failed) {
      const forOutput = jobsOf(db).filter((j) => j.outputId === o.id)
      expect(forOutput.map((j) => j.status)).toEqual(['superseded'])
    }
  })

  it('reconciles the latest config version', () => {
    const { db, deps } = setup()
    reconcile(deps, P)
    completeAll(db)
    // 같은 내용의 새 판은 아무것도 다시 만들지 않는다.
    configs.insert(db, P, JSON.stringify(exampleConfig()), null)
    expect(reconcile(deps, P)).toEqual({ outputs: TOTAL, queued: 0, unchanged: TOTAL, failed: 0, removed: 0 })
    // 옛 판이 아니라 최신 판을 따른다.
    const m = exampleConfig()
    m.profiles['readme-banner'].vars.title = 'Tote Notes 2'
    configs.insert(db, P, JSON.stringify(m), null)
    expect(reconcile(deps, P)).toEqual({ outputs: TOTAL, queued: 1, unchanged: TOTAL - 1, failed: 0, removed: 0 })
    expect(outputs.get(db, P, 'readme-banner/-/-/en')!.status).toBe('pending')
  })

  it('matching fingerprint still refreshes stored expansion and notes', () => {
    const { db, deps } = setup()
    reconcile(deps, P)
    completeAll(db)
    for (const o of outputs.list(db, P)) outputs.upsert(db, { ...o, expandedJson: '{}', notesJson: '["stale"]' })
    const before = jobsOf(db).length

    expect(reconcile(deps, P)).toEqual({ outputs: TOTAL, queued: 0, unchanged: TOTAL, failed: 0, removed: 0 })
    expect(jobsOf(db)).toHaveLength(before)
    for (const o of outputs.list(db, P)) {
      expect(o.status).toBe('done')
      expect(JSON.parse(o.expandedJson).bundle).toBeTypeOf('boolean')
      expect(o.notesJson).not.toBe('["stale"]')
    }
  })

  it('unreadable project template fails its outputs with the cause', () => {
    const { db, blobs, deps } = setup()
    templates.put(db, P, 'broken', blobs.put(new TextEncoder().encode('{ not json')))
    const m = exampleConfig()
    m.profiles['readme-banner'].template = 'project/broken'
    configs.insert(db, P, JSON.stringify(m), null)

    expect(reconcile(deps, P)).toMatchObject({ outputs: TOTAL, failed: 1 })
    const banner = outputs.get(db, P, 'readme-banner/-/-/en')!
    expect(banner.status).toBe('failed')
    expect(banner.error).toMatch(/^템플릿을 읽을 수 없음: project\/broken: .+/)
    expect(banner.error).not.toContain('알 수 없는 템플릿')
  })

  it('generation-failed output is not requeued until its fingerprint changes', () => {
    const { db, blobs, deps } = setup()
    reconcile(deps, P)
    completeAll(db)
    // 워커가 생성에 실패한 것처럼: 지문은 그대로, 상태만 failed.
    const id = 'appstore/list/iphone-6.9/en'
    const o = outputs.get(db, P, id)!
    outputs.upsert(db, { ...o, status: 'failed', error: '생성 실패' })
    const before = jobsOf(db).length

    expect(reconcile(deps, P)).toEqual({ outputs: TOTAL, queued: 0, unchanged: TOTAL, failed: 0, removed: 0 })
    expect(jobsOf(db)).toHaveLength(before)
    expect(outputs.get(db, P, id)).toMatchObject({ status: 'failed', error: '생성 실패', fingerprint: o.fingerprint })

    sources.put(db, {
      project: P,
      slot: 'screen-list',
      locale: 'en',
      hash: blobs.put(image('wide.png')),
      contentType: 'image/png',
      size: 0,
    })
    expect(reconcile(deps, P)).toEqual({ outputs: TOTAL, queued: 2, unchanged: TOTAL - 2, failed: 0, removed: 0 })
    const after = outputs.get(db, P, id)!
    expect(after.status).toBe('pending')
    expect(after.error).toBeNull()
    expect(after.fingerprint).not.toBe(o.fingerprint)
    expect(after.filesFingerprint).toBe(o.fingerprint)
    expect(jobsOf(db).filter((j) => j.outputId === id && j.status === 'queued')).toHaveLength(1)
  })

  it('no duplicate job for same fingerprint', () => {
    const { db, deps } = setup()
    reconcile(deps, P)
    const first = jobsOf(db)
    // running 작업도 같은 지문이면 새로 넣지 않는다.
    jobs.claimNext(db)
    expect(reconcile(deps, P)).toEqual({ outputs: TOTAL, queued: TOTAL, unchanged: 0, failed: 0, removed: 0 })
    const second = jobsOf(db)
    expect(second).toHaveLength(first.length)
    expect(second.filter((j) => j.status === 'superseded')).toHaveLength(0)
  })

  it('a changed fingerprint supersedes the queued job', () => {
    const { db, blobs, deps } = setup()
    reconcile(deps, P)
    const id = 'appstore/list/iphone-6.9/en'
    const old = jobsOf(db).find((j) => j.outputId === id)!
    sources.put(db, {
      project: P,
      slot: 'screen-list',
      locale: 'en',
      hash: blobs.put(image('wide.png')),
      contentType: 'image/png',
      size: 0,
    })
    reconcile(deps, P)
    const forOutput = jobsOf(db).filter((j) => j.outputId === id)
    expect(forOutput.map((j) => [j.id === old.id, j.status])).toEqual([
      [true, 'superseded'],
      [false, 'queued'],
    ])
    expect(forOutput[1].fingerprint).toBe(outputs.get(db, P, id)!.fingerprint)
  })

  it('project without config returns zeros', () => {
    const { db, deps } = setup()
    projects.ensure(db, 'empty')
    expect(reconcile(deps, 'empty')).toEqual({ outputs: 0, queued: 0, unchanged: 0, failed: 0, removed: 0 })
  })

  it('reconcileAll covers every project', () => {
    const { db, deps } = setup()
    projects.ensure(db, 'empty')
    expect(reconcileAll(deps)).toEqual([
      { project: 'empty', result: { outputs: 0, queued: 0, unchanged: 0, failed: 0, removed: 0 } },
      { project: P, result: { outputs: TOTAL, queued: TOTAL, unchanged: 0, failed: 0, removed: 0 } },
    ])
    expect(outputs.list(db, P)).toHaveLength(TOTAL)
    expect(jobsOf(db).filter((j) => j.status === 'queued')).toHaveLength(TOTAL)
  })

  it('reconcileAll isolates a project whose config no longer parses', () => {
    const { db, deps } = setup()
    // 'a-broken' 이 P 보다 먼저 돌아 실패 뒤에도 계속 가는지 본다.
    projects.ensure(db, 'a-broken')
    configs.insert(db, 'a-broken', JSON.stringify({ locales: ['en'], profiles: { x: { preset: 'nope' } } }), null)
    const results = reconcileAll(deps)
    expect(results.map((r) => r.project)).toEqual(['a-broken', P])
    const broken = results[0]
    expect('error' in broken && broken.error).toBeInstanceOf(Error)
    expect(results[1]).toEqual({ project: P, result: { outputs: TOTAL, queued: TOTAL, unchanged: 0, failed: 0, removed: 0 } })
    expect(outputs.list(db, 'a-broken')).toHaveLength(0)
    expect(outputs.list(db, P)).toHaveLength(TOTAL)
  })
})

describe('reconcile helpers', () => {
  it('sourceIndex maps the latest version per slot and locale', () => {
    const { db, blobs } = setup()
    const wide = blobs.put(image('wide.png'))
    sources.put(db, { project: P, slot: 'screen-list', locale: 'en', hash: wide, contentType: 'image/png', size: 0 })
    const index = sourceIndex(db, P)
    expect(index.logo).toEqual({ '*': sha256Hex(image('logo.svg')) })
    expect(index['screen-list']).toEqual({ ko: sha256Hex(image('screen-portrait.png')), en: wide })
  })

  it('projectTemplates adds project templates under project/', () => {
    const { db, blobs } = setup()
    const doc = projectTemplates(db, blobs, P)['builtin/og-basic']
    const hash = blobs.put(new TextEncoder().encode(canonicalJson(doc)))
    templates.put(db, P, 'mine', hash)
    const all = projectTemplates(db, blobs, P)
    expect(all['project/mine']).toEqual(doc)
    expect(all['builtin/banner-basic']).toBeDefined()
  })

  it('loadFontSet adds stored fonts to the bundled set', async () => {
    const db = openDb(':memory:')
    const blobs = new BlobStore(mkdtempSync(join(tmpdir(), 'mintage-fonts-')))
    const bundled = await loadFontSet(db, blobs)
    expect(bundled.hashes).toHaveLength(bundled.fonts.faces().length)
    const hash = blobs.put(new Uint8Array(readFileSync(new URL('fonts/inter-latin-400-normal.woff', FIXTURES))))
    const { put } = await import('../src/repo/fonts.ts')
    put(db, { name: 'Inter', weight: 400, style: 'normal', hash })
    const loaded = await loadFontSet(db, blobs)
    expect(loaded.hashes).toEqual([...bundled.hashes, hash])
    expect(loaded.fonts.faces().at(-1)).toMatchObject({ name: 'Inter', weight: 400, style: 'normal', hash })
  })
})
