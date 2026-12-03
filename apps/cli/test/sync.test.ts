import { existsSync, readFileSync, realpathSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { JobsResponse, OutputInfo } from '@mintage/core/light'
import { readLock } from '../src/lock.ts'
import { makeRepo, projectConfig, run, seedProject, type Repo } from './helpers/repo.ts'
import { startTestServer, type TestServer } from './helpers/server.ts'

type SyncJson = {
  captured: boolean
  push: { uploaded: unknown[] }
  jobs: JobsResponse
  pull: { downloaded: string[]; removed: string[]; failed: unknown[] }
}

// capture 스크립트가 cp 같은 외부 명령을 찾을 수 있게 한다.
const ENV = { PATH: process.env.PATH ?? '/usr/bin:/bin' }

let server: TestServer
let stalled: TestServer
const dirs: string[] = []

beforeAll(async () => {
  ;[server, stalled] = await Promise.all([startTestServer(), startTestServer({ worker: false })])
})

afterAll(async () => {
  await Promise.all([server?.stop(), stalled?.stop()])
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
})

async function get<T>(srv: TestServer, path: string): Promise<{ status: number; body: T }> {
  const res = await fetch(`${srv.url}${path}`, { headers: { Authorization: `Bearer ${srv.pushToken}` } })
  return { status: res.status, body: (await res.json()) as T }
}

type Profiles = Record<string, Record<string, unknown>>

/** 서버에 예시 설정(edit 로 고칠 수 있다)을 올리고 예시 레포를 만든다. */
async function seeded(project: string, srv = server, edit?: (profiles: Profiles) => void): Promise<Repo> {
  const config = projectConfig()
  edit?.(config.profiles as Profiles)
  await seedProject(srv, project, config)
  return makeRepo(srv, project, dirs)
}

/** 캡처 결과(temp/captures)를 치워 두고, capture 가 그것을 다시 만들게 한다. */
async function captureRepo(project: string) {
  const repo = await seeded(project)
  renameSync(join(repo.dir, 'temp/captures'), join(repo.dir, 'stash'))
  repo.config.capture = 'mkdir -p temp && cp -R stash temp/captures'
  repo.write(repo.config)
  return repo
}

// 테스트마다 실제 서버가 이미지를 만든다. 기계가 바쁘면 기본 5초를 넘긴다.
describe('capture', { timeout: 30_000 }, () => {
  it('without capture in mintage.json is a usage error', async () => {
    const { dir, config, write } = makeRepo(server, 'capture-none', dirs)
    delete config.capture
    write(config)
    const r = await run(dir, server, ['capture'])
    expect(r.code).toBe(2)
    expect(r.err).toContain('capture')
  })

  it('sync runs capture with locales env', async () => {
    const { dir, config, write } = await seeded('sync-locales')
    config.capture = 'printf %s "$MINTAGE_LOCALES" > locales.txt; echo captured-out; echo captured-err >&2'
    write(config)
    const r = await run(dir, server, ['sync', '--json'], undefined, ENV)
    expect(r.code, r.err).toBe(0)
    expect(readFileSync(join(dir, 'locales.txt'), 'utf8')).toBe('ko,en')
    // --json 이면 stdout 은 JSON 만이다. 캡처 출력은 stderr 로 흘린다.
    const res = JSON.parse(r.out) as SyncJson
    expect(res.captured).toBe(true)
    expect(r.err).toContain('captured-out')
    expect(r.err).toContain('captured-err')
  })

  it('capture runs in the mintage.json directory and streams output', async () => {
    const { dir, config, write } = makeRepo(server, 'capture-cwd', dirs)
    config.capture = 'pwd -P > where.txt; echo hello'
    write(config)
    const r = await run(join(dir, 'brand'), server, ['capture'], undefined, ENV)
    expect(r.code, r.err).toBe(0)
    expect(r.out).toContain('hello')
    expect(readFileSync(join(dir, 'where.txt'), 'utf8').trim()).toBe(realpathSync(dir))
  })
})

// 테스트마다 실제 서버가 이미지를 만든다. 기계가 바쁘면 기본 5초를 넘긴다.
describe('sync', { timeout: 30_000 }, () => {
  it('sync end to end with new shape', async () => {
    const { dir, config, write } = await captureRepo('sync-e2e')
    // favicon 은 받지 않는다.
    delete (config.outputs as Record<string, string>).favicon
    write(config)
    const r = await run(dir, server, ['sync'], undefined, ENV)
    expect(r.code, r.err).toBe(0)
    expect(existsSync(join(dir, 'temp/captures/ko/home.png'))).toBe(true)
    const { body: outs } = await get<OutputInfo[]>(server, '/api/v1/projects/sync-e2e/outputs')
    const mine = outs.filter((o) => o.key.profile !== 'favicon')
    const lock = readLock(dir)!
    expect(
      Object.values(lock.files)
        .map((e) => e.hash)
        .sort(),
    ).toEqual(mine.flatMap((o) => o.files.map((f) => f.hash)).sort())
    expect(Object.keys(lock.files)).toContain('docs/images/banner.png')
    expect(Object.keys(lock.files)).toContain('fastlane/screenshots/en-US/iphone-6.9-home.png')
    expect(Object.keys(lock.files).some((p) => p.startsWith('public/'))).toBe(false)
    for (const p of Object.keys(lock.files)) expect(existsSync(join(dir, p))).toBe(true)

    const again = await run(dir, server, ['sync', '--json'], undefined, ENV)
    expect(again.code, again.err).toBe(0)
    const res = JSON.parse(again.out) as SyncJson
    expect(res.captured).toBe(true)
    expect(res.push.uploaded).toEqual([])
    expect(res.jobs.done).toBe(true)
    expect(res.pull.downloaded).toEqual([])
    expect(res.pull.removed).toEqual([])
  })

  it('--no-capture skips capture', async () => {
    const { dir, config, write } = await seeded('sync-nocapture')
    config.capture = 'exit 7'
    write(config)
    const r = await run(dir, server, ['sync', '--no-capture', '--json'], undefined, ENV)
    expect(r.code, r.err).toBe(0)
    expect((JSON.parse(r.out) as SyncJson).captured).toBe(false)
  })

  it('capture failure stops before push', async () => {
    const { dir, config, write } = makeRepo(server, 'sync-capfail', dirs)
    config.capture = 'exit 3'
    write(config)
    const r = await run(dir, server, ['sync'], undefined, ENV)
    expect(r.code).toBe(1)
    expect(r.err).toContain('capture failed (exit 3)')
    const sources = await get<unknown>(server, '/api/v1/projects/sync-capfail/sources')
    expect(sources.status === 404 || (Array.isArray(sources.body) && sources.body.length === 0)).toBe(true)
  })

  it('failed outputs exit 1 but others pulled', async () => {
    const { dir, config, write } = await seeded('sync-failed', server, (p) => {
      const shots = p.appstore!.shots as { vars: { title: Record<string, string> } }[]
      delete shots[0]!.vars.title.en
    })
    delete config.capture
    write(config)
    const r = await run(dir, server, ['sync'], undefined, ENV)
    expect(r.code).toBe(1)
    expect(r.err).toMatch(/failed/)
    const { body: outs } = await get<OutputInfo[]>(server, '/api/v1/projects/sync-failed/outputs')
    expect(outs.some((o) => o.status === 'failed')).toBe(true)
    // pull 과 jobs 가 같은 실패를 알지만 한 번만 찍는다.
    for (const o of outs.filter((x) => x.status === 'failed')) expect(r.err.split(`failed: ${o.id}:`).length - 1).toBe(1)
    const done = outs.filter((o) => o.status === 'done').flatMap((o) => o.files)
    expect(done.length).toBeGreaterThan(0)
    const pulled = Object.values(readLock(dir)!.files).map((e) => e.hash)
    for (const f of done) expect(pulled).toContain(f.hash)
    for (const p of Object.keys(readLock(dir)!.files)) expect(existsSync(join(dir, p))).toBe(true)

    // 이 레포가 받지 않는 프로필의 실패는 종료 코드에 영향이 없다(pull 과 같은 규칙).
    delete (config.outputs as Record<string, string>).appstore
    write(config)
    const unmapped = await run(dir, server, ['sync'], undefined, ENV)
    expect(unmapped.code, unmapped.err).toBe(0)
    expect(unmapped.err).not.toMatch(/^failed: /m)
  })

  it('timeout exits 1', async () => {
    const { dir, config, write } = await seeded('sync-timeout', stalled)
    delete config.capture
    write(config)
    const started = Date.now()
    const r = await run(dir, stalled, ['sync', '--timeout', '2'], undefined, ENV)
    expect(r.code).toBe(1)
    expect(r.err).toMatch(/timed out with \d+ pending/)
    expect(r.err).toMatch(/waiting: \d+ pending/)
    expect(Date.now() - started).toBeLessThan(10_000)
    // 받은 것이 없어도 잠금은 남는다.
    expect(readLock(dir)).not.toBeNull()
  })

  it('--timeout must be a positive number', async () => {
    const { dir } = makeRepo(server, 'sync-badtimeout', dirs)
    const r = await run(dir, server, ['sync', '--timeout', 'abc'], undefined, ENV)
    expect(r.code).toBe(2)
  })
})
