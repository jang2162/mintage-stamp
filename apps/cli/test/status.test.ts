import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { editConfig, IMAGES, makeRepo, projectConfig, run, seedProject, waitJobs } from './helpers/repo.ts'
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
  configVersion: number
  unpulled: { profiles: string[]; failed: { id: string; error: string | null }[] }
  sources: { changed: string[]; missing: string[] }
  outputs: { pending: string[]; failed: { id: string; error: string | null; notes: string[] }[] }
  notes: { id: string; notes: string[] }[]
  stale: string[]
  modified: string[]
  errors: { path: string; message: string }[]
}

type Profiles = Record<string, Record<string, unknown>>

/** 서버에 예시 설정(edit 로 고칠 수 있다)을 올리고 예시 레포를 만든다. */
async function seeded(srv: TestServer, project: string, edit?: (profiles: Profiles) => void) {
  const config = projectConfig()
  edit?.(config.profiles as Profiles)
  const version = await seedProject(srv, project, config)
  return { ...makeRepo(srv, project, dirs), version }
}

/** 원본을 올리고 생성을 기다린 뒤 받는다. */
async function synced(dir: string, project: string) {
  expect((await run(dir, server, ['push'])).code).toBe(0)
  await waitJobs(server, project)
  expect((await run(dir, server, ['pull'])).code).toBe(0)
}

// 테스트마다 실제 서버가 이미지를 만든다. 기계가 바쁘면 기본 5초를 넘긴다.
describe('status', { timeout: 30_000 }, () => {
  it('up to date after push and pull', async () => {
    const { dir, version } = await seeded(server, 'status-clean')
    await synced(dir, 'status-clean')
    const r = await run(dir, server, ['status'])
    expect(r.code, r.err).toBe(0)
    expect(r.out.split('\n')[0]).toBe(`config v${version}`)
    expect(r.out).toContain('up to date')
    expect(r.out).not.toContain('not pulled by this repo')
  })

  it('status shows config version and unpulled profiles', async () => {
    // 이 레포가 받지 않는 appstore 의 산출물 하나가 실패한다.
    const { dir, config, write, version } = await seeded(server, 'status-unpulled', (p) => {
      const shots = p.appstore!.shots as { vars: { title: Record<string, string> } }[]
      delete shots[0]!.vars.title.en
    })
    config.outputs = { 'readme-banner': 'docs/images/banner.png' }
    write(config)
    await synced(dir, 'status-unpulled')

    const r = await run(dir, server, ['status'])
    expect(r.code, r.out).toBe(0)
    const lines = r.out.split('\n')
    expect(lines[0]).toBe(`config v${version}`)
    expect(lines).toContain('not pulled by this repo: appstore, favicon')
    expect(r.out).toMatch(/^failed \(not pulled by this repo\): appstore\/home\/[^:]+\/en: /m)
    expect(r.out).not.toMatch(/^failed: /m)
    expect(r.out).toContain('up to date')
    const json = JSON.parse((await run(dir, server, ['status', '--json'])).out) as StatusJson
    expect(json.upToDate).toBe(true)
    expect(json.configVersion).toBe(version)
    expect(json.unpulled.profiles).toEqual(['appstore', 'favicon'])
    expect(json.unpulled.failed.length).toBeGreaterThan(0)
    expect(json.outputs.failed).toEqual([])

    // 서버 설정이 바뀌면 판이 오르고, 서버에 없는 프로필을 가리키는 outputs 는 오류다.
    const next = await editConfig(server, 'status-unpulled', (c) => {
      const p = c.profiles as Profiles
      p.banner = p['readme-banner']!
      delete p['readme-banner']
    })
    await waitJobs(server, 'status-unpulled')
    const after = await run(dir, server, ['status'])
    expect(after.code).toBe(1)
    expect(after.out.split('\n')[0]).toBe(`config v${next}`)
    expect(after.out).toContain('error: outputs.readme-banner: unknown profile readme-banner')
    expect(after.out).toContain('not pulled by this repo: appstore, banner, favicon')
    // 받지 않게 된 것이 아니라 잠금에 둔 것이라 stale 이 아니다.
    expect(after.out).not.toContain('stale: docs/images/banner.png')
  })

  it('reports changed sources, pending and stale', async () => {
    const { dir } = await seeded(idle, 'status-pending')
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
    // 변수가 빠지면 전개 오류로 failed 가 된다.
    const { dir, config, write } = await seeded(idle, 'status-failed', (p) => {
      p['readme-banner']!.vars = { 'brand.background': '#0f172a', 'brand.foreground': '#ffffff' }
    })
    // en 판이 없으면 ko 판으로 대체하고 notes 에 적는다.
    const sources = config.sources as Record<string, Record<string, string>>
    sources['screen-list'] = { ko: 'temp/captures/ko/list.png' }
    write(config)
    expect((await run(dir, idle, ['push'])).code).toBe(0)
    const r = await run(dir, idle, ['status', '--json'])
    expect(r.code).toBe(1)
    const res = JSON.parse(r.out) as StatusJson
    const failed = res.outputs.failed.find((f) => f.id.startsWith('readme-banner'))!
    expect(failed.error).toContain('title')
    const note = res.notes.find((n) => n.id.startsWith('appstore/list/') && n.id.endsWith('/en'))!
    expect(note.notes).toEqual(['screen-list: en 없음 → ko 원본 사용'])
    const text = await run(dir, idle, ['status'])
    expect(text.code).toBe(1)
    expect(text.out).toMatch(new RegExp(`^failed: ${failed.id}: .*title`, 'm'))
    expect(text.out).toContain(`note: ${note.id}: screen-list: en 없음 → ko 원본 사용`)
  })

  for (const [kind, block] of [
    ['EISDIR', (dir: string) => mkdirSync(join(dir, 'docs/images/banner.png'))],
    ['ENOTDIR', (dir: string) => writeFileSync(join(dir, 'docs/images'), 'a file')],
  ] as const) {
    it(`${kind} path is reported, not a crash`, async () => {
      const project = `status-${kind.toLowerCase()}`
      const { dir } = await seeded(server, project)
      await synced(dir, project)
      rmSync(join(dir, 'docs/images'), { recursive: true })
      if (kind === 'EISDIR') mkdirSync(join(dir, 'docs/images'))
      block(dir)
      const r = await run(dir, server, ['status', '--json'])
      expect(r.code).toBe(1)
      expect(r.err).not.toContain('unexpected')
      const res = JSON.parse(r.out) as StatusJson
      expect(res.errors.map((e) => e.path)).toEqual(['docs/images/banner.png'])
      expect(res.modified).toEqual([])
      const text = await run(dir, server, ['status'])
      expect(text.out).toMatch(/^error: docs\/images\/banner\.png: /m)
    })
  }

  it('a locked path that became a directory is reported, not a crash', async () => {
    const { dir } = await seeded(server, 'status-locked-dir')
    await synced(dir, 'status-locked-dir')
    // 서버에서 프로필 이름이 바뀌면 이 레포의 outputs 는 알 수 없는 프로필을 가리킨다 — planPull 은 그 잠금 파일을 읽지 않는다.
    await editConfig(server, 'status-locked-dir', (c) => {
      const p = c.profiles as Profiles
      p.banner = p['readme-banner']!
      delete p['readme-banner']
    })
    await waitJobs(server, 'status-locked-dir')
    rmSync(join(dir, 'docs/images/banner.png'))
    mkdirSync(join(dir, 'docs/images/banner.png'))
    const r = await run(dir, server, ['status', '--json'])
    expect(r.code).toBe(1)
    expect(r.err).not.toContain('unexpected')
    const res = JSON.parse(r.out) as StatusJson
    expect(res.errors.map((e) => e.path)).toContain('docs/images/banner.png')
    expect(res.modified).not.toContain('docs/images/banner.png')
    const text = await run(dir, server, ['status'])
    expect(text.out).toMatch(/^error: docs\/images\/banner\.png: /m)
  })

  it('a source missing locally is informational, not out of date', async () => {
    const { dir } = await seeded(server, 'status-not-present')
    await synced(dir, 'status-not-present')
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
    const { dir } = await seeded(server, 'status-stale')
    await synced(dir, 'status-stale')
    await editConfig(server, 'status-stale', (c) => {
      const banner = (c.profiles as Profiles)['readme-banner']!
      banner.vars = { ...(banner.vars as object), title: 'Changed' }
    })
    await waitJobs(server, 'status-stale')
    const r = await run(dir, server, ['status'])
    expect(r.code).toBe(1)
    expect(r.out).toContain('stale: docs/images/banner.png')
  })
})
