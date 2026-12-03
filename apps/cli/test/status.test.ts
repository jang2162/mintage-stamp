import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { IMAGES, makeRepo, run, waitJobs } from './helpers/repo.ts'
import { startTestServer, type TestServer } from './helpers/server.ts'

let server: TestServer
let idle: TestServer
const dirs: string[] = []

beforeAll(async () => {
  ;[server, idle] = await Promise.all([startTestServer(), startTestServer({ worker: false })])
})

afterAll(async () => {
  await Promise.all([server?.stop(), idle?.stop()])
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
})

type StatusJson = {
  upToDate: boolean
  sources: { changed: string[]; missing: string[] }
  outputs: { pending: string[]; failed: { id: string; error: string | null; notes: string[] }[] }
  notes: { id: string; notes: string[] }[]
  stale: string[]
  modified: string[]
}

describe('status', () => {
  it('up to date after push and pull', async () => {
    const { dir } = makeRepo(server, 'status-clean', dirs)
    expect((await run(dir, server, ['push'])).code).toBe(0)
    await waitJobs(server, 'status-clean')
    expect((await run(dir, server, ['pull'])).code).toBe(0)
    const r = await run(dir, server, ['status'])
    expect(r.code, r.err).toBe(0)
    expect(r.out).toContain('up to date')
  })

  it('reports changed sources, pending and stale', async () => {
    const { dir } = makeRepo(idle, 'status-pending', dirs)
    expect((await run(dir, idle, ['push'])).code).toBe(0)
    copyFileSync(join(IMAGES, 'wide.png'), join(dir, 'temp/captures/en/list.png'))
    const r = await run(dir, idle, ['status', '--json'])
    expect(r.code).toBe(1)
    const res = JSON.parse(r.out) as StatusJson
    expect(res.upToDate).toBe(false)
    expect(res.sources.changed).toEqual(['screen-list[en] temp/captures/en/list.png'])
    expect(res.outputs.pending.length).toBeGreaterThan(0)
    // 생성 전이라 받을 파일이 없다 — stale 이 아니다.
    expect(res.stale).toEqual([])
    const text = await run(dir, idle, ['status'])
    expect(text.out).toContain('changed locally: source screen-list[en] temp/captures/en/list.png')
    expect(text.out).toMatch(/^pending: /m)
  })

  it('status reports failed with error and fallback notes', async () => {
    const { dir, manifest, write } = makeRepo(idle, 'status-failed', dirs)
    const profiles = manifest.profiles as Record<string, Record<string, unknown>>
    // 변수가 빠지면 전개 오류로 failed 가 된다.
    profiles['readme-banner']!.vars = { 'brand.background': '#0f172a', 'brand.foreground': '#ffffff' }
    // en 판이 없으면 ko 판으로 대체하고 notes 에 적는다.
    const sources = manifest.sources as Record<string, Record<string, string>>
    sources['screen-list'] = { ko: 'temp/captures/ko/list.png' }
    write(manifest)
    expect((await run(dir, idle, ['push'])).code).toBe(0)
    const r = await run(dir, idle, ['status', '--json'])
    expect(r.code).toBe(1)
    const res = JSON.parse(r.out) as StatusJson
    const failed = res.outputs.failed.find((f) => f.id.startsWith('readme-banner'))!
    expect(failed.error).toContain('title')
    const note = res.notes.find((n) => n.id.startsWith('appstore/list/') && n.id.endsWith('/en'))!
    expect(note.notes).toEqual(['screen-list: en 없음 → ko 판 사용'])
    const text = await run(dir, idle, ['status'])
    expect(text.code).toBe(1)
    expect(text.out).toMatch(new RegExp(`^failed: ${failed.id}: .*title`, 'm'))
    expect(text.out).toContain(`note: ${note.id}: screen-list: en 없음 → ko 판 사용`)
  })

  for (const [kind, block] of [
    ['EISDIR', (dir: string) => mkdirSync(join(dir, 'docs/images/banner.png'))],
    ['ENOTDIR', (dir: string) => writeFileSync(join(dir, 'docs/images'), 'a file')],
  ] as const) {
    it(`${kind} path is reported, not a crash`, async () => {
      const project = `status-${kind.toLowerCase()}`
      const { dir } = makeRepo(server, project, dirs)
      expect((await run(dir, server, ['push'])).code).toBe(0)
      await waitJobs(server, project)
      expect((await run(dir, server, ['pull'])).code).toBe(0)
      rmSync(join(dir, 'docs/images'), { recursive: true })
      if (kind === 'EISDIR') mkdirSync(join(dir, 'docs/images'))
      block(dir)
      const r = await run(dir, server, ['status', '--json'])
      expect(r.code).toBe(1)
      expect(r.err).not.toContain('unexpected')
      const res = JSON.parse(r.out) as StatusJson & { errors: { path: string; message: string }[] }
      expect(res.errors.map((e) => e.path)).toEqual(['docs/images/banner.png'])
      expect(res.modified).toEqual([])
      const text = await run(dir, server, ['status'])
      expect(text.out).toMatch(/^error: docs\/images\/banner\.png: /m)
    })
  }

  it('a source missing locally is informational, not out of date', async () => {
    const { dir } = makeRepo(server, 'status-not-present', dirs)
    expect((await run(dir, server, ['push'])).code).toBe(0)
    await waitJobs(server, 'status-not-present')
    expect((await run(dir, server, ['pull'])).code).toBe(0)
    // 원본을 커밋하지 않는 레포의 새 클론: 캡처 결과가 없다.
    rmSync(join(dir, 'temp'), { recursive: true })
    const r = await run(dir, server, ['status'])
    expect(r.code, r.out).toBe(0)
    expect(r.out).toContain('not present locally (run mintage capture): source screen-home[ko] temp/captures/ko/home.png')
    expect(r.out).toContain('up to date')
    const json = await run(dir, server, ['status', '--json'])
    expect(json.code).toBe(0)
    const res = JSON.parse(json.out) as StatusJson
    expect(res.upToDate).toBe(true)
    expect(res.sources.changed).toEqual([])
    expect(res.sources.missing).toContain('screen-home[ko] temp/captures/ko/home.png')
  })

  it('reports stale after the server regenerates', async () => {
    const { dir, manifest, write } = makeRepo(server, 'status-stale', dirs)
    expect((await run(dir, server, ['push'])).code).toBe(0)
    await waitJobs(server, 'status-stale')
    expect((await run(dir, server, ['pull'])).code).toBe(0)
    const profiles = manifest.profiles as Record<string, Record<string, unknown>>
    profiles['readme-banner']!.vars = { ...(profiles['readme-banner']!.vars as object), title: 'Changed' }
    write(manifest)
    expect((await run(dir, server, ['push'])).code).toBe(0)
    await waitJobs(server, 'status-stale')
    const r = await run(dir, server, ['status'])
    expect(r.code).toBe(1)
    expect(r.out).toContain('stale: docs/images/banner.png')
  })
})
