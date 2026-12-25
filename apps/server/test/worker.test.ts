import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { builtinPresets, generateOutput, sha256Hex } from '@mintage/core'
import type { ExpandedOutput, GenerateContext, GeneratedFile, OutputFile, PresetRegistry } from '@mintage/core'
import { DEFAULT_ORG_ID } from '@sillplate/config'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { BlobStorage, BlobStore } from '../src/blobs.ts'
import type { Db } from '../src/db.ts'
import { loadFontSet, reconcile as reconcileTx, writeProject } from '../src/reconcile.ts'
import { claimNextJob } from '../src/system.ts'
import * as jobsTx from '../src/repo/jobs.ts'
import type { JobRow } from '../src/repo/jobs.ts'
import * as configsTx from '../src/repo/configs.ts'
import * as outputsTx from '../src/repo/outputs.ts'
import * as projectsTx from '../src/repo/projects.ts'
import * as sourcesTx from '../src/repo/sources.ts'
import { JobQueue } from '../src/worker.ts'
import { onDb, rows, serverDb } from './pg.ts'
const sources = onDb(sourcesTx)
const projects = onDb(projectsTx)
const configs = onDb(configsTx)
const jobs = onDb(jobsTx)
const outputs = onDb(outputsTx)

const FIXTURES = new URL('../../../packages/core/test/fixtures/', import.meta.url)
const image = (name: string): Uint8Array => new Uint8Array(readFileSync(new URL(`images/${name}`, FIXTURES)))
const exampleConfig = (): Record<string, any> => JSON.parse(readFileSync(new URL('project-config.example.json', FIXTURES), 'utf8'))

const P = 'tote-notes'

/** 배너 하나와 파비콘 하나만 남긴 작은 설정. 그리는 시간을 줄인다. */
function smallConfig(): Record<string, any> {
  const m = exampleConfig()
  delete m.profiles.appstore
  return m
}

/** 저장이 하는 것과 같이 프로젝트를 잠그고 재조정한다. */
const reconcile = async (deps: Env['deps'], project: string) => {
  const counts = await writeProject(deps.db.tenant(DEFAULT_ORG_ID), project, (t) => reconcileTx(t, deps, project))
  return counts!
}

let fontHashes: string[]

type Env = {
  db: Db
  files: BlobStorage
  blobs: BlobStore
  blobDir: string
  deps: { db: Db; blobs: BlobStore; fontHashes: string[]; presets: PresetRegistry }
}

async function setup(config: Record<string, any> = exampleConfig()): Promise<Env> {
  const db = await serverDb()
  const dataDir = mkdtempSync(join(tmpdir(), 'mintage-worker-'))
  const files = new BlobStorage(dataDir)
  const blobDir = join(dataDir, 'orgs', DEFAULT_ORG_ID, 'blobs')
  const blobs = files.forOrg(DEFAULT_ORG_ID)
  await projects.ensure(db, P)
  const put = async (slot: string, locale: string, file: string, contentType = 'image/png'): Promise<void> => {
    await sources.put(db, { project: P, slot, locale, hash: blobs.put(image(file)), contentType, size: 0 })
  }
  await put('logo', '*', 'logo.svg', 'image/svg+xml')
  for (const locale of ['ko', 'en']) {
    await put('screen-home', locale, 'screen-portrait.png')
    await put('screen-list', locale, 'screen-portrait.png')
  }
  await configs.insert(db, P, JSON.stringify(config), null)
  return { db, files, blobs, blobDir, deps: { db, blobs, fontHashes, presets: builtinPresets } }
}

async function jobsOf(db: Db): Promise<JobRow[]> {
  const ids = await rows<{ id: number }>(db, 'SELECT id FROM jobs ORDER BY id')
  return Promise.all(ids.map(async ({ id }) => (await jobs.get(db, id))!))
}

const filesOf = async (db: Db, id: string): Promise<OutputFile[]> => JSON.parse((await outputs.get(db, P, id))!.filesJson)

type Generate = (out: ExpandedOutput, ctx: GenerateContext) => Promise<GeneratedFile[]>

const queues: JobQueue[] = []
async function startQueue(env: Env, concurrency: number, generate?: Generate): Promise<JobQueue> {
  const q = new JobQueue({ db: env.db, blobs: env.files, concurrency, ...(generate ? { generate } : {}) })
  queues.push(q)
  await q.start()
  return q
}

beforeAll(async () => {
  fontHashes = (await loadFontSet([], new BlobStore(mkdtempSync(join(tmpdir(), 'mintage-fonts-'))))).hashes
})

afterEach(async () => {
  await Promise.all(queues.splice(0).map((q) => q.stop()))
})

describe('JobQueue', () => {
  it('generates and stores files', async () => {
    const env = await setup()
    await reconcile(env.deps, P)
    const q = await startQueue(env, 2)
    await q.drain()

    const rows = await outputs.list(env.db, P)
    expect(rows).toHaveLength(10)
    for (const o of rows) {
      expect(o.status).toBe('done')
      expect(o.error).toBeNull()
      expect(o.filesFingerprint).toBe(o.fingerprint)
      const files: OutputFile[] = JSON.parse(o.filesJson)
      expect(files.length).toBeGreaterThan(0)
      // 서버는 파일 이름까지만 안다 — 산출물 안에서 유일하고 디렉터리가 없다.
      expect(new Set(files.map((f) => f.name)).size).toBe(files.length)
      if (!JSON.parse(o.expandedJson).bundle) expect(files).toHaveLength(1)
      for (const f of files) {
        expect(env.blobs.has(f.hash)).toBe(true)
        expect(env.blobs.get(f.hash).length).toBe(f.size)
        expect(f.name).not.toContain('/')
      }
    }
    expect((await jobsOf(env.db)).every((j) => j.status === 'done')).toBe(true)
  }, 120_000)

  it('stale job result is discarded', async () => {
    const env = await setup(smallConfig())
    await reconcile(env.deps, P)
    const banner = 'readme-banner/-/-/en'
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    let started!: () => void
    const bannerStarted = new Promise<void>((r) => (started = r))
    let bannerCalls = 0
    let oldBytes: Uint8Array | undefined
    const generate: Generate = async (out, ctx) => {
      const files = await generateOutput(out, ctx)
      if (out.key.profile === 'readme-banner' && bannerCalls++ === 0) {
        // 옛 결과를 만든 뒤, 들고 있는 동안 입력이 바뀐다.
        oldBytes = files[0].bytes
        started()
        await gate
      }
      return files
    }
    const q = await startQueue(env, 1, generate)
    await bannerStarted
    const oldJob = (await jobsOf(env.db)).find((j) => j.outputId === banner && j.status === 'running')!
    expect(oldJob).toBeDefined()

    const m = smallConfig()
    m.profiles['readme-banner'].vars.title = 'Tote Notes 2'
    await configs.insert(env.db, P, JSON.stringify(m), null)
    await reconcile(env.deps, P)
    const newFingerprint = (await outputs.get(env.db, P, banner))!.fingerprint
    expect(newFingerprint).not.toBe(oldJob.fingerprint)

    release()
    await q.drain()

    expect((await jobs.get(env.db, oldJob.id))!.status).toBe('superseded')
    const o = (await outputs.get(env.db, P, banner))!
    expect(o.status).toBe('done')
    expect(o.fingerprint).toBe(newFingerprint)
    expect(bannerCalls).toBe(2)
    // 옛 제목으로 그린 결과가 아니다.
    const [stored] = await filesOf(env.db, banner)
    expect(stored.hash).not.toBe(sha256Hex(oldBytes!))
    const newJob = (await jobsOf(env.db)).find((j) => j.outputId === banner && j.id !== oldJob.id)!
    expect(newJob.status).toBe('done')
  }, 60_000)

  it('restart requeues running once', async () => {
    const env = await setup(smallConfig())
    await reconcile(env.deps, P)
    // 이전 서버가 꺼내 들고 있던 작업.
    const claimed = (await claimNextJob(env.db.pg, env.db.mode))!
    expect(claimed.status).toBe('running')

    const runs = new Map<string, number>()
    let maxActivePerOutput = 0
    const generate: Generate = async (out, ctx) => {
      const id = [out.key.profile, out.key.shot ?? '-', out.key.device ?? '-', out.key.locale ?? '-'].join('/')
      runs.set(id, (runs.get(id) ?? 0) + 1)
      for (const o of await outputs.list(env.db, P)) {
        const active = (await jobsOf(env.db)).filter((j) => j.outputId === o.id && (j.status === 'queued' || j.status === 'running'))
        maxActivePerOutput = Math.max(maxActivePerOutput, active.length)
      }
      return generateOutput(out, ctx)
    }
    const q = await startQueue(env, 2, generate)
    await q.drain()

    expect(runs.get(claimed.outputId)).toBe(1)
    expect([...runs.values()].every((n) => n === 1)).toBe(true)
    expect(maxActivePerOutput).toBeLessThanOrEqual(1)
    expect((await jobs.get(env.db, claimed.id))!.status).toBe('done')
    expect(await jobsOf(env.db)).toHaveLength(2)
    expect((await outputs.list(env.db, P)).every((o) => o.status === 'done')).toBe(true)
  }, 60_000)

  it('a config var that is not a color fails the job without fetching', async () => {
    const fetchSpy = vi.fn(async () => new Response(new Uint8Array()))
    vi.stubGlobal('fetch', fetchSpy)
    try {
      const m = smallConfig()
      m.profiles['readme-banner'].vars['brand.background'] = 'red 0%), url(http://example.com/x'
      const env = await setup(m)
      await reconcile(env.deps, P)
      const q = await startQueue(env, 1)
      await q.drain()
      const banner = (await outputs.get(env.db, P, 'readme-banner/-/-/en'))!
      expect(banner.status).toBe('failed')
      expect(banner.error).toContain('brand.background')
      expect(fetchSpy).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('generation error marks failed', async () => {
    // 파비콘에는 배너와 다른 원본을 줘서 그 blob 만 깨뜨린다.
    const m = smallConfig()
    m.profiles.favicon.sources = { icon: 'icon' }
    const env = await setup(m)
    const icon = env.blobs.put(image('logo.png'))
    await sources.put(env.db, { project: P, slot: 'icon', locale: '*', hash: icon, contentType: 'image/png', size: 0 })
    await reconcile(env.deps, P)
    writeFileSync(join(env.blobDir, 'sha256', icon.slice(0, 2), icon.slice(2, 4), icon), new TextEncoder().encode('not an image'))
    const q = await startQueue(env, 1)
    await q.drain()

    const favicon = (await outputs.get(env.db, P, 'favicon/-/-/-'))!
    expect(favicon.status).toBe('failed')
    expect(favicon.error).toBeTypeOf('string')
    expect(favicon.error!.length).toBeGreaterThan(0)
    const faviconJob = (await jobsOf(env.db)).find((j) => j.outputId === 'favicon/-/-/-')!
    expect(faviconJob.status).toBe('failed')
    expect(faviconJob.error).toBe(favicon.error)
    // 다른 작업은 계속 돈다.
    expect((await outputs.get(env.db, P, 'readme-banner/-/-/en'))!.status).toBe('done')
    expect((await jobsOf(env.db)).find((j) => j.outputId === 'readme-banner/-/-/en')!.status).toBe('done')
  }, 60_000)

  it('a failed regeneration keeps the old files with the fingerprint that made them', async () => {
    const env = await setup(smallConfig())
    await reconcile(env.deps, P)
    let fail = false
    const generate: Generate = async (out, ctx) => {
      if (fail) throw new Error('생성 실패')
      return generateOutput(out, ctx)
    }
    const q = await startQueue(env, 1, generate)
    await q.drain()
    const banner = 'readme-banner/-/-/en'
    const before = (await outputs.get(env.db, P, banner))!
    expect(before.status).toBe('done')
    expect(before.filesFingerprint).toBe(before.fingerprint)

    fail = true
    const m = smallConfig()
    m.profiles['readme-banner'].vars.title = 'Tote Notes 2'
    await configs.insert(env.db, P, JSON.stringify(m), null)
    await reconcile(env.deps, P)
    q.kick()
    await q.drain()

    const after = (await outputs.get(env.db, P, banner))!
    expect(after.status).toBe('failed')
    expect(after.fingerprint).not.toBe(before.fingerprint)
    expect(after.filesJson).toBe(before.filesJson)
    expect(after.filesFingerprint).toBe(before.fingerprint)
  }, 60_000)

  it('corrupted expanded_json fails only that job without an unhandled rejection', async () => {
    const env = await setup(smallConfig())
    await reconcile(env.deps, P)
    const favicon = 'favicon/-/-/-'
    await outputs.upsert(env.db, { ...(await outputs.get(env.db, P, favicon))!, expandedJson: '{ not json' })
    const rejections: unknown[] = []
    const onRejection = (r: unknown): void => void rejections.push(r)
    process.on('unhandledRejection', onRejection)
    try {
      const q = await startQueue(env, 1)
      await q.drain()
      // 처리되지 않은 거부는 다음 틱에 보고된다.
      await new Promise((r) => setTimeout(r, 10))
    } finally {
      process.off('unhandledRejection', onRejection)
    }
    expect(rejections).toEqual([])
    const o = (await outputs.get(env.db, P, favicon))!
    expect(o.status).toBe('failed')
    expect(o.error).toBeTypeOf('string')
    const job = (await jobsOf(env.db)).find((j) => j.outputId === favicon)!
    expect(job.status).toBe('failed')
    expect(job.error).toBe(o.error)
    expect((await outputs.get(env.db, P, 'readme-banner/-/-/en'))!.status).toBe('done')
  }, 60_000)

  it('a failure while recording the result is logged and the queue keeps going', async () => {
    const env = await setup(smallConfig())
    await reconcile(env.deps, P)
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const rejections: unknown[] = []
    const onRejection = (r: unknown): void => void rejections.push(r)
    process.on('unhandledRejection', onRejection)
    let loggedCalls: unknown[][] = []
    let calls = 0
    const generate: Generate = async (out) => {
      // 첫 작업의 결과 기록이 DB 오류로 실패하게 만든다(기록 트랜잭션 안의 첫 쓰기가 막힌다).
      if (calls++ === 0)
        await rows(
          env.db,
          `CREATE FUNCTION public.block() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'disk on fire'; END $$;
           CREATE TRIGGER block_outputs BEFORE UPDATE ON outputs FOR EACH ROW EXECUTE FUNCTION public.block()`,
        )
      else await rows(env.db, 'DROP TRIGGER IF EXISTS block_outputs ON outputs')
      return [{ name: 'out.png', bytes: new TextEncoder().encode(out.fingerprint), contentType: 'image/png' }]
    }
    try {
      const q = await startQueue(env, 1, generate)
      await q.drain()
      await new Promise((r) => setTimeout(r, 10))
    } finally {
      process.off('unhandledRejection', onRejection)
      // mockRestore 는 호출 기록을 지우므로 먼저 옮겨 둔다.
      loggedCalls = [...logged.mock.calls]
      logged.mockRestore()
    }
    expect(rejections).toEqual([])
    expect(calls).toBe(2)
    expect(loggedCalls).toHaveLength(1)
    const [, detail] = loggedCalls[0] as [string, { recordError: Error }]
    expect(detail.recordError.message).toContain('disk on fire')
    // 기록에 실패한 작업은 running 으로 남는다(재시작 때 다시 돈다). 다른 작업은 끝난다.
    expect((await jobsOf(env.db)).map((j) => j.status).sort()).toEqual(['done', 'running'])
  }, 60_000)

  it('concurrency respected', async () => {
    const env = await setup()
    await reconcile(env.deps, P)
    let inFlight = 0
    let maxInFlight = 0
    const met = Promise.withResolvers<void>()
    const generate: Generate = async (out) => {
      inFlight++
      maxInFlight = Math.max(maxInFlight, inFlight)
      if (inFlight === 2) met.resolve()
      try {
        // 둘이 만날 때까지 붙든다. 그 뒤의 20ms 는 셋째가 끼어들 틈이다.
        await met.promise
        await new Promise((r) => setTimeout(r, 20))
        return [{ name: 'out.png', bytes: new TextEncoder().encode(out.fingerprint), contentType: 'image/png' }]
      } finally {
        inFlight--
      }
    }
    const q = await startQueue(env, 2, generate)
    await q.drain()
    expect(maxInFlight).toBe(2)
    expect((await outputs.list(env.db, P)).every((o) => o.status === 'done')).toBe(true)
  })

  it('kick wakes an idle queue', async () => {
    const env = await setup(smallConfig())
    const generate: Generate = async (out) => [
      { name: 'out.png', bytes: new TextEncoder().encode(out.fingerprint), contentType: 'image/png' },
    ]
    const q = await startQueue(env, 2, generate)
    await q.drain()
    await reconcile(env.deps, P)
    q.kick()
    await q.drain()
    expect((await outputs.list(env.db, P)).every((o) => o.status === 'done')).toBe(true)
  })

  it('a throwing onSettled listener cannot stall the queue', async () => {
    const env = await setup(smallConfig())
    const generate: Generate = async (out) => [
      { name: 'out.png', bytes: new TextEncoder().encode(out.fingerprint), contentType: 'image/png' },
    ]
    await reconcile(env.deps, P)
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const q = new JobQueue({ db: env.db, blobs: env.files, concurrency: 1, generate })
      q.onSettled(() => {
        throw new Error('listener boom')
      })
      await q.start()
      await q.drain()
      await new Promise((r) => setTimeout(r, 20))
      expect(unhandled).not.toHaveBeenCalled()
      expect(log).toHaveBeenCalled()
      expect((await outputs.list(env.db, P)).every((o) => o.status === 'done')).toBe(true)
      await q.stop()
    } finally {
      process.off('unhandledRejection', unhandled)
      log.mockRestore()
    }
  })
})
