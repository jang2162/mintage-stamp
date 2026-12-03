import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { sha256Hex, type OutputInfo } from '@mintage/core/light'
import { readLock, type LockFile } from '../src/lock.ts'
import { planPull } from '../src/plan-pull.ts'
import { listFiles, makeRepo, run, waitJobs } from './helpers/repo.ts'
import { startTestServer, type TestServer } from './helpers/server.ts'

function output(id: string, files: [string, string][], filesFingerprint: string | null = `fp-${id}`): OutputInfo {
  return {
    id,
    key: { profile: id, shot: null, device: null, locale: null },
    status: 'done',
    fingerprint: filesFingerprint ?? 'x',
    files: files.map(([path, hash]) => ({ path, hash, contentType: 'image/png', size: 1 })),
    filesFingerprint,
    notes: [],
    error: null,
    updatedAt: '2026-12-03T00:00:00.000Z',
  }
}

function lock(files: Record<string, string>): LockFile {
  return {
    version: 1,
    server: 'http://s',
    project: 'p',
    files: Object.fromEntries(Object.entries(files).map(([p, hash]) => [p, { outputId: 'o', hash, filesFingerprint: 'old' }])),
  }
}

const disk = (files: Record<string, string>) => (rel: string) => files[rel] ?? null

describe('planPull', () => {
  it('downloads files never generated before only when filesFingerprint is set', () => {
    const plan = planPull([output('a', [['a.png', 'h1']]), output('b', [], null)], null, disk({}))
    expect(plan.download).toEqual([{ path: 'a.png', hash: 'h1', outputId: 'a', filesFingerprint: 'fp-a' }])
    expect(plan.overwriteModified).toEqual([])
  })

  it('keeps old files of pending and failed outputs', () => {
    const o = { ...output('a', [['a.png', 'h1']]), status: 'failed' as const, error: 'boom' }
    expect(planPull([o], null, disk({})).download.map((d) => d.path)).toEqual(['a.png'])
  })

  it('disk equal to server is keep, even without a lock', () => {
    const plan = planPull([output('a', [['a.png', 'h1']])], null, disk({ 'a.png': 'h1' }))
    expect(plan.keep).toEqual(['a.png'])
    expect(plan.download).toEqual([])
  })

  it('touched file with unchanged server is keepModified', () => {
    const plan = planPull([output('a', [['a.png', 'h1']])], lock({ 'a.png': 'h1' }), disk({ 'a.png': 'mine' }))
    expect(plan.keepModified).toEqual(['a.png'])
    expect(plan.download).toEqual([])
  })

  it('server change downloads and flags a touched file', () => {
    const plan = planPull(
      [
        output('a', [
          ['a.png', 'h2'],
          ['b.png', 'h2'],
        ]),
      ],
      lock({ 'a.png': 'h1', 'b.png': 'h1' }),
      disk({ 'a.png': 'mine', 'b.png': 'h1' }),
    )
    expect(plan.download.map((d) => d.path)).toEqual(['a.png', 'b.png'])
    expect(plan.overwriteModified).toEqual(['a.png'])
  })

  it('untracked file in the way is overwritten with a warning', () => {
    const plan = planPull([output('a', [['a.png', 'h1']])], null, disk({ 'a.png': 'other' }))
    expect(plan.download.map((d) => d.path)).toEqual(['a.png'])
    expect(plan.overwriteModified).toEqual(['a.png'])
  })

  it('a deleted file is downloaded again without a warning', () => {
    const plan = planPull([output('a', [['a.png', 'h1']])], lock({ 'a.png': 'h1' }), disk({}))
    expect(plan.download.map((d) => d.path)).toEqual(['a.png'])
    expect(plan.overwriteModified).toEqual([])
    expect(plan.keepModified).toEqual([])
  })

  it('locked file no longer produced is removed only when untouched', () => {
    const plan = planPull([], lock({ 'a.png': 'h1', 'b.png': 'h1', 'c.png': 'h1' }), disk({ 'a.png': 'h1', 'b.png': 'mine' }))
    expect(plan.remove).toEqual(['a.png'])
    expect(plan.keepModified).toEqual(['b.png'])
  })

  it('unreadable disk path is a per-file error and the rest proceeds', () => {
    const throwing = (rel: string) => {
      if (rel === 'bad.png' || rel === 'old.png') throw new Error('path is a directory')
      return null
    }
    const plan = planPull(
      [
        output('a', [
          ['bad.png', 'h1'],
          ['ok.png', 'h2'],
        ]),
      ],
      lock({ 'old.png': 'h0' }),
      throwing,
    )
    expect(plan.errors).toEqual([
      { path: 'bad.png', message: 'path is a directory' },
      { path: 'old.png', message: 'path is a directory' },
    ])
    expect(plan.download.map((d) => d.path)).toEqual(['ok.png'])
    expect(plan.remove).toEqual([])
  })

  it('same path from two outputs is an error', () => {
    const plan = planPull([output('a', [['x.png', 'h1']]), output('b', [['x.png', 'h2']])], null, disk({}))
    expect(plan.errors).toEqual([{ path: 'x.png', message: 'produced by both a and b' }])
    expect(plan.download).toEqual([])
  })
})

let server: TestServer
const dirs: string[] = []

beforeAll(async () => {
  server = await startTestServer()
})

afterAll(async () => {
  await server?.stop()
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
})

async function pushed(project: string) {
  const repo = makeRepo(server, project, dirs)
  const r = await run(repo.dir, server, ['push', '--json'])
  if (r.code !== 0) throw new Error(r.err)
  await waitJobs(server, project)
  return repo
}

async function outputs(project: string): Promise<OutputInfo[]> {
  const res = await fetch(`${server.url}/api/v1/projects/${project}/outputs`, { headers: { Authorization: `Bearer ${server.pushToken}` } })
  return (await res.json()) as OutputInfo[]
}

const hashOf = (dir: string, rel: string) => sha256Hex(readFileSync(join(dir, rel)))

describe('pull', () => {
  it('pull writes files and lock', async () => {
    const { dir } = await pushed('pull-writes')
    const r = await run(dir, server, ['pull'])
    expect(r.code, r.err).toBe(0)
    const outs = await outputs('pull-writes')
    const files = outs.flatMap((o) => o.files)
    expect(files.length).toBeGreaterThan(0)
    expect(r.out).toContain(`downloaded ${files.length}, removed 0, unchanged 0`)
    const lockFile = readLock(dir)!
    expect(lockFile.project).toBe('pull-writes')
    expect(lockFile.server).toBe(server.url)
    expect(Object.keys(lockFile.files).length).toBe(files.length)
    for (const o of outs) {
      for (const f of o.files) {
        expect(hashOf(dir, f.path)).toBe(f.hash)
        expect(lockFile.files[f.path]).toEqual({ outputId: o.id, hash: f.hash, filesFingerprint: o.filesFingerprint })
      }
    }
  })

  it('second pull is a no-op', async () => {
    const { dir } = await pushed('pull-noop')
    expect((await run(dir, server, ['pull'])).code).toBe(0)
    const before = readFileSync(join(dir, 'mintage-lock.json'), 'utf8')
    const r = await run(dir, server, ['pull', '--json'])
    expect(r.code, r.err).toBe(0)
    const res = JSON.parse(r.out) as { downloaded: string[]; removed: string[]; unchanged: number }
    expect(res.downloaded).toEqual([])
    expect(res.removed).toEqual([])
    expect(res.unchanged).toBe(Object.keys(readLock(dir)!.files).length)
    expect(readFileSync(join(dir, 'mintage-lock.json'), 'utf8')).toBe(before)
  })

  it('--server overrides mintage.json', async () => {
    const { dir, manifest, write } = await pushed('pull-flag')
    manifest.server = 'http://127.0.0.1:1'
    write(manifest)
    const r = await run(dir, server, ['pull', '--server', server.url])
    expect(r.code, r.err).toBe(0)
    expect(readLock(dir)!.server).toBe(server.url)
  })

  it('locally modified file', async () => {
    const { dir, manifest, write } = await pushed('pull-modified')
    expect((await run(dir, server, ['pull'])).code).toBe(0)
    const banner = 'docs/images/banner.png'

    // 손댄 파일 + 서버 그대로 → 덮지 않는다.
    writeFileSync(join(dir, banner), 'mine')
    let r = await run(dir, server, ['pull'])
    expect(r.code, r.err).toBe(0)
    expect(readFileSync(join(dir, banner), 'utf8')).toBe('mine')
    expect(r.err).toContain(`warning: kept locally modified file: ${banner}`)
    const st = await run(dir, server, ['status'])
    expect(st.code).toBe(1)
    expect(st.out).toContain(`modified locally: ${banner}`)

    // 서버가 새로 만든 뒤 pull → 덮고 경고한다.
    const profiles = manifest.profiles as Record<string, Record<string, unknown>>
    profiles['readme-banner']!.vars = { ...(profiles['readme-banner']!.vars as object), title: 'Tote Notes 2' }
    write(manifest)
    expect((await run(dir, server, ['push'])).code).toBe(0)
    await waitJobs(server, 'pull-modified')
    r = await run(dir, server, ['pull'])
    expect(r.code, r.err).toBe(0)
    expect(r.err).toContain(`warning: overwrote locally modified file: ${banner}`)
    expect(hashOf(dir, banner)).toBe(readLock(dir)!.files[banner]!.hash)

    // 프로필을 지워 삭제 대상이 되어도 손댄 파일은 남긴다.
    writeFileSync(join(dir, banner), 'mine again')
    delete profiles['readme-banner']
    write(manifest)
    expect((await run(dir, server, ['push'])).code).toBe(0)
    r = await run(dir, server, ['pull'])
    expect(r.code, r.err).toBe(0)
    expect(readFileSync(join(dir, banner), 'utf8')).toBe('mine again')
    expect(r.err).toContain(`warning: kept locally modified file: ${banner}`)
    expect(readLock(dir)!.files[banner]).toBeUndefined()
  })

  it('removed output deletes untouched file only', async () => {
    const { dir, manifest, write } = await pushed('pull-removed')
    expect((await run(dir, server, ['pull'])).code).toBe(0)
    const favicon = Object.keys(readLock(dir)!.files).filter((p) => p.startsWith('public/'))
    expect(favicon.length).toBeGreaterThan(1)
    const [touched, ...untouched] = favicon
    writeFileSync(join(dir, touched!), 'mine')
    delete (manifest.profiles as Record<string, unknown>).favicon
    write(manifest)
    expect((await run(dir, server, ['push'])).code).toBe(0)
    const r = await run(dir, server, ['pull'])
    expect(r.code, r.err).toBe(0)
    expect(r.out).toContain(`removed ${untouched.length},`)
    for (const p of untouched) expect(existsSync(join(dir, p))).toBe(false)
    expect(readFileSync(join(dir, touched!), 'utf8')).toBe('mine')
    expect(Object.keys(readLock(dir)!.files).some((p) => p.startsWith('public/'))).toBe(false)
  })

  it('deleted file is restored and reported', async () => {
    const { dir } = await pushed('pull-restored')
    expect((await run(dir, server, ['pull'])).code).toBe(0)
    const banner = 'docs/images/banner.png'
    const hash = readLock(dir)!.files[banner]!.hash
    rmSync(join(dir, banner))
    const r = await run(dir, server, ['pull'])
    expect(r.code, r.err).toBe(0)
    expect(r.out).toContain(`restored ${banner}`)
    expect(r.out).toContain('downloaded 1, removed 0,')
    expect(r.err).not.toContain('warning')
    expect(hashOf(dir, banner)).toBe(hash)
  })

  for (const [kind, block] of [
    ['EISDIR', (dir: string) => mkdirSync(join(dir, 'docs/images/banner.png'), { recursive: true })],
    ['ENOTDIR', (dir: string) => (mkdirSync(join(dir, 'docs'), { recursive: true }), writeFileSync(join(dir, 'docs/images'), 'a file'))],
  ] as const) {
    it(`${kind} target path fails only that file`, async () => {
      const project = `pull-${kind.toLowerCase()}`
      const { dir } = await pushed(project)
      block(dir)
      const r = await run(dir, server, ['pull'])
      expect(r.code).toBe(1)
      expect(r.err).toContain('error: docs/images/banner.png:')
      expect(r.err).not.toContain('unexpected')
      const others = (await outputs(project)).flatMap((o) => o.files).filter((f) => f.path !== 'docs/images/banner.png')
      expect(Object.keys(readLock(dir)!.files).sort()).toEqual(others.map((f) => f.path).sort())
      for (const f of others) expect(hashOf(dir, f.path)).toBe(f.hash)
    })
  }

  it('server-failed outputs are listed after the rest is pulled and exit 1', async () => {
    const repo = makeRepo(server, 'pull-server-failed', dirs)
    const profiles = repo.manifest.profiles as Record<string, { shots?: { id: string; vars: { title: Record<string, string> } }[] }>
    // 언어 변수가 빠지면 그 산출물은 서버에서 failed 가 된다.
    delete profiles.appstore!.shots![0]!.vars.title.en
    repo.write(repo.manifest)
    expect((await run(repo.dir, server, ['push'])).code).toBe(0)
    await waitJobs(server, 'pull-server-failed')
    const outs = await outputs('pull-server-failed')
    const failed = outs.filter((o) => o.status === 'failed')
    expect(failed.length).toBeGreaterThan(0)

    const r = await run(repo.dir, server, ['pull'])
    expect(r.code).toBe(1)
    for (const o of failed) expect(r.err).toContain(`failed: ${o.id}: ${o.error}`)
    // 실패 목록은 받은 것을 다 쓴 뒤에 나온다.
    const done = outs.filter((o) => o.status === 'done').flatMap((o) => o.files)
    expect(done.length).toBeGreaterThan(0)
    for (const f of done) expect(hashOf(repo.dir, f.path)).toBe(f.hash)

    const json = await run(repo.dir, server, ['pull', '--json'])
    expect(json.code).toBe(1)
    const res = JSON.parse(json.out) as { failedOutputs: { id: string; error: string | null }[] }
    expect(res.failedOutputs).toEqual(failed.map((o) => ({ id: o.id, error: o.error })))
  })

  it('partial failure keeps lock consistent', async () => {
    const { dir } = await pushed('pull-partial')
    const files = (await outputs('pull-partial')).flatMap((o) => o.files)
    const broken = files.find((f) => f.path === 'docs/images/banner.png')!
    const failing: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.endsWith(`/api/v1/blobs/${broken.hash}`)) {
        return new Response(JSON.stringify({ error: { code: 'internal', message: 'boom' } }), { status: 500 })
      }
      return fetch(input, init)
    }
    const r = await run(dir, server, ['pull'], failing)
    expect(r.code).toBe(1)
    expect(r.err).toContain(broken.path)
    expect(existsSync(join(dir, broken.path))).toBe(false)
    expect(listFiles(dir).filter((p) => p.includes('.mintage-tmp-'))).toEqual([])
    const lockFile = readLock(dir)!
    expect(lockFile.files[broken.path]).toBeUndefined()
    const others = files.filter((f) => f.path !== broken.path)
    expect(Object.keys(lockFile.files).sort()).toEqual(others.map((f) => f.path).sort())
    for (const f of others) expect(hashOf(dir, f.path)).toBe(f.hash)
  })
})
