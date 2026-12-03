import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { runCli } from '../src/cli.ts'
import { diffManifest } from '../src/manifest-diff.ts'
import { startTestServer, type TestServer } from './helpers/server.ts'
import { testIo } from './helpers/io.ts'

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), '../../../packages/core/test/fixtures')
const IMAGES = join(FIXTURES, 'images')

// 산출물은 pending 이면 다시 올려도 queued 로 세므로, queued 0 을 보려면 생성까지 끝나야 한다.
let server: TestServer
let rendering: TestServer
const dirs: string[] = []

beforeAll(async () => {
  ;[server, rendering] = await Promise.all([startTestServer({ worker: false }), startTestServer()])
})

afterAll(async () => {
  await Promise.all([server?.stop(), rendering?.stop()])
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
})

type PushJson = {
  uploaded: { slot: string; locale: string }[]
  templates: string[]
  diff: { added: string[]; removed: string[]; changed: string[]; other: string[] }
  result: { outputs: number; queued: number; unchanged: number; failed: number; removed: number }
}

/** 예시 매니페스트와 고정 이미지를 임시 레포에 복사한다. project 는 테스트마다 다르게 준다. */
function repo(project: string, srv = server): { dir: string; manifest: Record<string, unknown>; write(m: unknown, indent?: number): void } {
  const dir = mkdtempSync(join(tmpdir(), 'mintage-cli-push-'))
  dirs.push(dir)
  mkdirSync(join(dir, '.git'))
  const manifest = JSON.parse(readFileSync(join(FIXTURES, 'manifest.example.json'), 'utf8')) as Record<string, unknown>
  manifest.server = srv.url
  manifest.project = project
  const copy = (from: string, to: string) => {
    mkdirSync(dirname(join(dir, to)), { recursive: true })
    copyFileSync(join(IMAGES, from), join(dir, to))
  }
  copy('logo.svg', 'brand/logo.svg')
  for (const l of ['ko', 'en']) {
    copy('screen-portrait.png', `temp/captures/${l}/home.png`)
    copy('screen-portrait.png', `temp/captures/${l}/list.png`)
  }
  const write = (m: unknown, indent = 2) => writeFileSync(join(dir, 'mintage.json'), `${JSON.stringify(m, null, indent)}\n`)
  write(manifest)
  return { dir, manifest, write }
}

async function waitJobs(srv: TestServer, project: string): Promise<void> {
  for (;;) {
    const res = await fetch(`${srv.url}/api/v1/projects/${project}/jobs?wait=30`, {
      headers: { Authorization: `Bearer ${srv.pushToken}` },
    })
    if (((await res.json()) as { done: boolean }).done) return
  }
}

async function push(dir: string, json = true, srv = server): Promise<{ code: number; out: string; err: string }> {
  const io = testIo(dir, { MINTAGE_TOKEN: srv.pushToken, XDG_CONFIG_HOME: join(dir, '.config') })
  const code = await runCli(json ? ['push', '--json'] : ['push'], io)
  return { code, out: io.out.join(''), err: io.err.join('') }
}

describe('push', () => {
  it('first push uploads everything and queues', async () => {
    const { dir } = repo('push-first')
    const r = await push(dir)
    expect(r.code, r.err).toBe(0)
    const res = JSON.parse(r.out) as PushJson
    expect(res.uploaded.map((u) => `${u.slot}[${u.locale}]`).sort()).toEqual([
      'logo[*]',
      'screen-home[en]',
      'screen-home[ko]',
      'screen-list[en]',
      'screen-list[ko]',
    ])
    expect(res.diff.added.sort()).toEqual(['appstore', 'favicon', 'readme-banner'])
    expect(res.result.queued).toBeGreaterThan(0)
    expect(res.result.queued).toBe(res.result.outputs)
  })

  it('second push uploads nothing', async () => {
    const { dir } = repo('push-second', rendering)
    expect((await push(dir, true, rendering)).code).toBe(0)
    await waitJobs(rendering, 'push-second')
    const r = await push(dir, true, rendering)
    expect(r.code, r.err).toBe(0)
    const res = JSON.parse(r.out) as PushJson
    expect(res.uploaded).toEqual([])
    expect(res.result.queued).toBe(0)
    expect(res.diff).toEqual({ added: [], removed: [], changed: [], other: [] })
  })

  it('changed source uploads only that one', async () => {
    const { dir } = repo('push-changed')
    expect((await push(dir)).code).toBe(0)
    copyFileSync(join(IMAGES, 'wide.png'), join(dir, 'temp/captures/en/list.png'))
    const r = await push(dir)
    expect(r.code, r.err).toBe(0)
    const res = JSON.parse(r.out) as PushJson
    expect(res.uploaded).toEqual([{ slot: 'screen-list', locale: 'en' }])
    expect(res.result.queued).toBeGreaterThan(0)
  })

  it('diff prints added removed changed', async () => {
    const { dir, manifest, write } = repo('push-diff')
    expect((await push(dir)).code).toBe(0)
    const profiles = manifest.profiles as Record<string, Record<string, unknown>>
    delete profiles.favicon
    profiles['readme-banner']!.vars = { title: 'Tote Notes 2' }
    profiles.banner2 = { ...profiles['readme-banner']!, out: 'docs/images/banner2.png' }
    manifest.capture = 'pnpm capture:all'
    write(manifest)
    const r = await push(dir, false)
    expect(r.code, r.err).toBe(0)
    const lines = r.out.split('\n')
    expect(lines).toContain('+ profile banner2')
    expect(lines).toContain('- profile favicon')
    expect(lines).toContain('~ profile readme-banner')
    expect(lines).toContain('~ capture')
    expect(lines).not.toContain('~ profile appstore')
    expect(r.out).toMatch(/^outputs \d+, queued \d+, unchanged \d+, failed \d+, removed \d+$/m)
  })

  it('diff ignores formatting', async () => {
    const { dir, manifest, write } = repo('push-format', rendering)
    expect((await push(dir, true, rendering)).code).toBe(0)
    await waitJobs(rendering, 'push-format')
    // 키 순서를 뒤집고 들여쓰기를 바꾼다 — 값은 그대로다.
    const reversed = Object.fromEntries(Object.entries(manifest).reverse())
    write(reversed, 4)
    const r = await push(dir, true, rendering)
    expect(r.code, r.err).toBe(0)
    const res = JSON.parse(r.out) as PushJson
    expect(res.diff).toEqual({ added: [], removed: [], changed: [], other: [] })
    expect(res.result.queued).toBe(0)
  })

  it('missing source file exits 2', async () => {
    const { dir } = repo('push-missing')
    rmSync(join(dir, 'temp/captures/ko/list.png'))
    const r = await push(dir, false)
    expect(r.code).toBe(2)
    expect(r.err).toContain('source file missing: screen-list[ko] temp/captures/ko/list.png')
  })
})

describe('diffManifest', () => {
  const base = {
    server: 'http://x',
    project: 'p',
    locales: ['en'],
    defaultLocale: 'en',
    sources: {},
    profiles: { a: { preset: 'favicon', out: 'public/' } },
  }

  it('null before means every profile is added', () => {
    expect(diffManifest(null, base)).toEqual({ added: ['a'], removed: [], changed: [], other: [] })
  })

  it('reports other top-level fields', () => {
    const after = { ...base, locales: ['en', 'ko'] }
    expect(diffManifest(base, after)).toEqual({ added: [], removed: [], changed: [], other: ['locales'] })
  })
})
