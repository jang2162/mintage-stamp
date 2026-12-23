import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { sha256Hex } from '@mintage/core/hash'
import { outputKeyId, type OutputInfo, type OutputKey, type RepoConfig } from '@mintage/core/light'
import { readLock, type LockFile } from '../src/lock.ts'
import { planPull } from '../src/plan-pull.ts'
import { api, editConfig, listFiles, makeRepo, projectConfig, run, seedProject, waitJobs } from './helpers/repo.ts'
import { startTestServer, type TestServer } from './helpers/server.ts'

type Extra = Partial<Omit<OutputInfo, 'key'>> & { key?: Partial<OutputKey> }

function output(
  profile: string,
  files: [string, string][],
  filesFingerprint: string | null = `fp-${profile}`,
  extra: Extra = {},
): OutputInfo {
  const key: OutputKey = { profile, shot: null, device: null, locale: null, ...extra.key }
  const id = outputKeyId(key)
  return {
    id,
    status: 'done',
    bundle: false,
    localeDir: key.locale,
    format: 'png',
    fingerprint: filesFingerprint ?? 'x',
    files: files.map(([name, hash]) => ({ name, hash, contentType: 'image/png', size: 1 })),
    filesFingerprint,
    notes: [],
    error: null,
    updatedAt: '2026-12-03T00:00:00.000Z',
    ...extra,
    key,
  }
}

/** 레포 설정. 값을 주지 않은 프로필은 파일 이름 그대로 레포 루트에 받는다. */
function repo(outputs: Record<string, string> | string[]): RepoConfig {
  const map = Array.isArray(outputs) ? Object.fromEntries(outputs.map((p) => [p, '{name}.png'])) : outputs
  return { server: 'http://s', project: 'p', sources: {}, outputs: map }
}

function lock(files: Record<string, string>, outputId = 'o/-/-/-'): LockFile {
  return {
    version: 1,
    server: 'http://s',
    project: 'p',
    files: Object.fromEntries(Object.entries(files).map(([p, hash]) => [p, { outputId, hash, filesFingerprint: 'old' }])),
  }
}

const disk = (files: Record<string, string>) => (rel: string) => files[rel] ?? null

describe('planPull', () => {
  it('downloads files never generated before only when filesFingerprint is set', () => {
    const plan = planPull([output('a', [['a.png', 'h1']]), output('b', [], null)], repo(['a', 'b']), null, disk({}))
    expect(plan.download).toEqual([{ path: 'a.png', hash: 'h1', outputId: 'a/-/-/-', filesFingerprint: 'fp-a' }])
    expect(plan.overwriteModified).toEqual([])
    expect(plan.errors).toEqual([])
  })

  it('keeps old files of pending and failed outputs', () => {
    const o = output('a', [['a.png', 'h1']], 'fp-a', { status: 'failed', error: 'boom' })
    expect(planPull([o], repo(['a']), null, disk({})).download.map((d) => d.path)).toEqual(['a.png'])
  })

  it('disk equal to server is keep, even without a lock', () => {
    const plan = planPull([output('a', [['a.png', 'h1']])], repo(['a']), null, disk({ 'a.png': 'h1' }))
    expect(plan.keep).toEqual(['a.png'])
    expect(plan.download).toEqual([])
  })

  it('touched file with unchanged server is keepModified', () => {
    const plan = planPull([output('a', [['a.png', 'h1']])], repo(['a']), lock({ 'a.png': 'h1' }), disk({ 'a.png': 'mine' }))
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
      repo({ a: 'out/' }),
      lock({ 'out/a.png': 'h1', 'out/b.png': 'h1' }),
      disk({ 'out/a.png': 'mine', 'out/b.png': 'h1' }),
    )
    expect(plan.download.map((d) => d.path)).toEqual(['out/a.png', 'out/b.png'])
    expect(plan.overwriteModified).toEqual(['out/a.png'])
  })

  it('untracked file in the way is overwritten with a warning', () => {
    const plan = planPull([output('a', [['a.png', 'h1']])], repo(['a']), null, disk({ 'a.png': 'other' }))
    expect(plan.download.map((d) => d.path)).toEqual(['a.png'])
    expect(plan.overwriteModified).toEqual(['a.png'])
  })

  it('a deleted file is downloaded again without a warning', () => {
    const plan = planPull([output('a', [['a.png', 'h1']])], repo(['a']), lock({ 'a.png': 'h1' }), disk({}))
    expect(plan.download.map((d) => d.path)).toEqual(['a.png'])
    expect(plan.overwriteModified).toEqual([])
    expect(plan.keepModified).toEqual([])
  })

  it('locked file no longer produced is removed only when untouched', () => {
    const plan = planPull([], repo([]), lock({ 'a.png': 'h1', 'b.png': 'h1', 'c.png': 'h1' }), disk({ 'a.png': 'h1', 'b.png': 'mine' }))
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
      repo(['a']),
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
    const plan = planPull([output('a', [['x.png', 'h1']]), output('b', [['x.png', 'h2']])], repo(['a', 'b']), null, disk({}))
    expect(plan.errors).toEqual([{ path: 'x.png', message: 'produced by both a/-/-/- and b/-/-/-' }])
    expect(plan.download).toEqual([])
  })

  it('resolves directory and template paths', () => {
    const icons = output(
      'icons',
      [
        ['favicon.ico', 'h1'],
        ['icon-192.png', 'h2'],
      ],
      'fp-i',
      { bundle: true, format: null },
    )
    const ko = output('shots', [['home.png', 'h3']], 'fp-ko', { key: { locale: 'ko' }, localeDir: 'ko' })
    const en = output('shots', [['home.png', 'h4']], 'fp-en', { key: { locale: 'en' }, localeDir: 'en-US' })
    const plan = planPull([icons, ko, en], repo({ icons: 'public/', shots: 'store/{locale}/{name}.png' }), null, disk({}))
    expect(plan.errors).toEqual([])
    expect(plan.download.map((d) => [d.path, d.outputId])).toEqual([
      ['public/favicon.ico', 'icons/-/-/-'],
      ['public/icon-192.png', 'icons/-/-/-'],
      ['store/ko/home.png', 'shots/-/-/ko'],
      ['store/en-US/home.png', 'shots/-/-/en'],
    ])
  })

  it('profiles not in outputs are not pulled', () => {
    const plan = planPull([output('a', [['a.png', 'h1']]), output('b', [['b.png', 'h2']])], repo(['a']), null, disk({}))
    expect(plan.download.map((d) => d.path)).toEqual(['a.png'])
    expect(plan.errors).toEqual([])
  })

  it('unknown profile keeps locked files', () => {
    const locked = lock({ 'old/a.png': 'h1', 'old/b.png': 'h1' }, 'gone/-/-/-')
    const plan = planPull([output('a', [['a.png', 'h2']])], repo({ a: '{name}.png', gone: 'old/' }), locked, disk({ 'old/a.png': 'h1' }))
    expect(plan.errors).toEqual([{ path: 'outputs.gone', message: 'unknown profile gone' }])
    expect(plan.keepLocked).toEqual(['old/a.png', 'old/b.png'])
    expect(plan.remove).toEqual([])
    expect(plan.keepModified).toEqual([])
    expect(plan.download.map((d) => d.path)).toEqual(['a.png'])
  })

  it('placeholder error keeps locked files', () => {
    const ko = output('shots', [['home.png', 'h3']], 'fp-ko', { key: { locale: 'ko' }, localeDir: 'ko' })
    const en = output('shots', [['home.png', 'h4']], 'fp-en', { key: { locale: 'en' }, localeDir: 'en' })
    const locked = lock({ 'store/home.png': 'h0' }, 'shots/-/-/ko')
    const plan = planPull([ko, en], repo({ shots: 'store/{name}.png' }), locked, disk({ 'store/home.png': 'h0' }))
    expect(plan.errors).toHaveLength(1)
    expect(plan.errors[0]!.path).toBe('outputs.shots')
    expect(plan.errors[0]!.message).toContain('{locale}')
    expect(plan.keepLocked).toEqual(['store/home.png'])
    expect(plan.download).toEqual([])
    expect(plan.remove).toEqual([])
  })

  it('removed mapping deletes untouched files', () => {
    const plan = planPull(
      [
        output('a', [
          ['a.png', 'h1'],
          ['b.png', 'h1'],
        ]),
      ],
      repo({}),
      lock({ 'out/a.png': 'h1', 'out/b.png': 'h1' }, 'a/-/-/-'),
      disk({ 'out/a.png': 'h1', 'out/b.png': 'mine' }),
    )
    expect(plan.errors).toEqual([])
    expect(plan.keepLocked).toEqual([])
    expect(plan.remove).toEqual(['out/a.png'])
    expect(plan.keepModified).toEqual(['out/b.png'])
  })

  it('failures of unmapped profiles do not fail pull', () => {
    const a = output('a', [['a.png', 'h1']], 'fp-a', { status: 'failed', error: 'boom a' })
    const b = output('b', [['b.png', 'h2']], 'fp-b', { status: 'failed', error: 'boom b' })
    const plan = planPull([a, b], repo(['a']), null, disk({}))
    expect(plan.failedOutputs).toEqual([{ id: 'a/-/-/-', error: 'boom a' }])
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

type Profiles = Record<string, Record<string, unknown>>

/** 서버에 예시 설정을 올리고(edit 로 고칠 수 있다) 예시 레포에서 원본을 올린 뒤 생성을 기다린다. */
async function pushed(project: string, edit?: (profiles: Profiles) => void) {
  const config = projectConfig()
  edit?.(config.profiles as Profiles)
  await seedProject(server, project, config)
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
const readText = (dir: string, rel: string) => readFileSync(join(dir, rel), 'utf8')
const BANNER = 'docs/images/banner.png'

/** 잠금이 서버 산출물(profiles 의 것만)과 맞고, 디스크의 파일이 잠금의 해시와 같은지 본다. */
function expectLockMatches(dir: string, outs: OutputInfo[], profiles: string[]) {
  const lockFile = readLock(dir)!
  const mine = outs.filter((o) => profiles.includes(o.key.profile) && o.filesFingerprint !== null)
  expect(Object.keys(lockFile.files).length).toBe(mine.flatMap((o) => o.files).length)
  for (const [path, entry] of Object.entries(lockFile.files)) {
    const o = mine.find((x) => x.id === entry.outputId)!
    expect(o, path).toBeDefined()
    expect(o.files.map((f) => f.hash)).toContain(entry.hash)
    expect(entry.filesFingerprint).toBe(o.filesFingerprint)
    expect(hashOf(dir, path)).toBe(entry.hash)
  }
  return lockFile
}

// 테스트마다 실제 서버가 이미지를 만든다. 기계가 바쁘면 기본 5초를 넘긴다.
describe('pull', { timeout: 30_000 }, () => {
  it('pull writes files and lock at the repo paths', async () => {
    const { dir } = await pushed('pull-writes')
    const r = await run(dir, server, ['pull'])
    expect(r.code, r.err).toBe(0)
    const outs = await outputs('pull-writes')
    const files = outs.flatMap((o) => o.files)
    expect(files.length).toBeGreaterThan(0)
    expect(r.out).toContain(`downloaded ${files.length}, removed 0, unchanged 0`)
    const lockFile = expectLockMatches(dir, outs, ['readme-banner', 'appstore', 'favicon'])
    expect(lockFile.project).toBe('pull-writes')
    expect(lockFile.server).toBe(server.url)
    const paths = Object.keys(lockFile.files)
    expect(paths).toContain(BANNER)
    // 틀: {locale} 은 프리셋 localeMap 을 거친 값(en → en-US)이다.
    expect(paths).toContain('fastlane/screenshots/en-US/iphone-6.9-home.png')
    expect(paths).toContain('fastlane/screenshots/ko/ipad-13-list.png')
    // 디렉터리: 묶음 파일 이름 그대로.
    const favicon = outs.find((o) => o.key.profile === 'favicon')!
    for (const f of favicon.files) expect(lockFile.files[`public/${f.name}`]?.hash).toBe(f.hash)
  })

  it('pull with project-scoped token works', async () => {
    const { dir } = await pushed('pull-scoped')
    const issued = await api(server, 'POST', '/tokens', { name: 'scoped', scope: 'read', project: 'pull-scoped' })
    expect(issued.status).toBe(201)
    const { token } = (await issued.json()) as { token: string }
    const r = await run(dir, server, ['pull'], undefined, { MINTAGE_TOKEN: token })
    expect(r.code, r.err).toBe(0)
    expectLockMatches(dir, await outputs('pull-scoped'), ['readme-banner', 'appstore', 'favicon'])
  })

  it('second pull is a no-op', async () => {
    const { dir } = await pushed('pull-noop')
    expect((await run(dir, server, ['pull'])).code).toBe(0)
    const before = readText(dir, 'mintage-lock.json')
    const r = await run(dir, server, ['pull', '--json'])
    expect(r.code, r.err).toBe(0)
    const res = JSON.parse(r.out) as { downloaded: string[]; removed: string[]; unchanged: number }
    expect(res.downloaded).toEqual([])
    expect(res.removed).toEqual([])
    expect(res.unchanged).toBe(Object.keys(readLock(dir)!.files).length)
    expect(readText(dir, 'mintage-lock.json')).toBe(before)
  })

  it('--server overrides mintage.json', async () => {
    const { dir, config, write } = await pushed('pull-flag')
    config.server = 'http://127.0.0.1:1'
    write(config)
    const r = await run(dir, server, ['pull', '--server', server.url])
    expect(r.code, r.err).toBe(0)
    expect(readLock(dir)!.server).toBe(server.url)
  })

  it('locally modified file', async () => {
    const { dir, config, write } = await pushed('pull-modified')
    expect((await run(dir, server, ['pull'])).code).toBe(0)

    // 손댄 파일 + 서버 그대로 → 덮지 않는다.
    writeFileSync(join(dir, BANNER), 'mine')
    let r = await run(dir, server, ['pull'])
    expect(r.code, r.err).toBe(0)
    expect(readText(dir, BANNER)).toBe('mine')
    expect(r.err).toContain(`warning: kept locally modified file: ${BANNER}`)
    const st = await run(dir, server, ['status'])
    expect(st.code).toBe(1)
    expect(st.out).toContain(`modified locally: ${BANNER}`)

    // 서버가 새로 만든 뒤 pull → 덮고 경고한다.
    await editConfig(server, 'pull-modified', (c) => {
      const banner = (c.profiles as Profiles)['readme-banner']!
      banner.vars = { ...(banner.vars as object), title: 'Tote Notes 2' }
    })
    await waitJobs(server, 'pull-modified')
    r = await run(dir, server, ['pull'])
    expect(r.code, r.err).toBe(0)
    expect(r.err).toContain(`warning: overwrote locally modified file: ${BANNER}`)
    expect(hashOf(dir, BANNER)).toBe(readLock(dir)!.files[BANNER]!.hash)

    // 매핑을 빼 삭제 대상이 되어도 손댄 파일은 남긴다.
    writeFileSync(join(dir, BANNER), 'mine again')
    delete (config.outputs as Record<string, string>)['readme-banner']
    write(config)
    r = await run(dir, server, ['pull'])
    expect(r.code, r.err).toBe(0)
    expect(readText(dir, BANNER)).toBe('mine again')
    expect(r.err).toContain(`warning: kept locally modified file: ${BANNER}`)
    expect(readLock(dir)!.files[BANNER]).toBeUndefined()
  })

  it('removed mapping deletes untouched files only', async () => {
    const { dir, config, write } = await pushed('pull-removed')
    expect((await run(dir, server, ['pull'])).code).toBe(0)
    const favicon = Object.keys(readLock(dir)!.files).filter((p) => p.startsWith('public/'))
    expect(favicon.length).toBeGreaterThan(1)
    const [touched, ...untouched] = favicon
    writeFileSync(join(dir, touched!), 'mine')
    delete (config.outputs as Record<string, string>).favicon
    write(config)
    const r = await run(dir, server, ['pull'])
    expect(r.code, r.err).toBe(0)
    expect(r.out).toContain(`removed ${untouched.length},`)
    for (const p of untouched) expect(existsSync(join(dir, p))).toBe(false)
    expect(readText(dir, touched!)).toBe('mine')
    expect(Object.keys(readLock(dir)!.files).some((p) => p.startsWith('public/'))).toBe(false)
  })

  it('profile removed on the server deletes untouched files', async () => {
    const { dir, config, write } = await pushed('pull-server-removed')
    expect((await run(dir, server, ['pull'])).code).toBe(0)
    const favicon = Object.keys(readLock(dir)!.files).filter((p) => p.startsWith('public/'))
    await editConfig(server, 'pull-server-removed', (c) => delete (c.profiles as Profiles).favicon)
    delete (config.outputs as Record<string, string>).favicon
    write(config)
    const r = await run(dir, server, ['pull'])
    expect(r.code, r.err).toBe(0)
    for (const p of favicon) expect(existsSync(join(dir, p))).toBe(false)
  })

  it('renamed profile keeps old files', async () => {
    const { dir } = await pushed('pull-renamed')
    expect((await run(dir, server, ['pull'])).code).toBe(0)
    const before = readText(dir, 'mintage-lock.json')
    const bannerHash = hashOf(dir, BANNER)

    // 서버에서 프로필 이름만 바꾼다. 레포의 outputs 는 옛 이름을 가리킨다.
    expect((await run(dir, server, ['config', 'get', '--out', 'c.json'])).code).toBe(0)
    const file = JSON.parse(readText(dir, 'c.json')) as { version: number; config: { profiles: Profiles } }
    file.config.profiles.banner = file.config.profiles['readme-banner']!
    delete file.config.profiles['readme-banner']
    writeFileSync(join(dir, 'c.json'), JSON.stringify(file))
    const set = await run(dir, server, ['config', 'set', 'c.json'])
    expect(set.code, set.err).toBe(0)
    await waitJobs(server, 'pull-renamed')

    const r = await run(dir, server, ['pull'])
    expect(r.code).toBe(1)
    expect(r.err).toContain('error: outputs.readme-banner: unknown profile readme-banner')
    expect(hashOf(dir, BANNER)).toBe(bannerHash)
    expect(readText(dir, 'mintage-lock.json')).toBe(before)
    // 이름을 바꾼 프로필의 파일은 이 레포가 받지 않는다.
    expect(r.out).toContain('downloaded 0, removed 0,')
  })

  it('placeholder error keeps old files and exits 1', async () => {
    const { dir, config, write } = await pushed('pull-placeholder')
    expect((await run(dir, server, ['pull'])).code).toBe(0)
    const before = readText(dir, 'mintage-lock.json')
    ;(config.outputs as Record<string, string>).appstore = 'fastlane/screenshots/{device}-{shot}.png'
    write(config)
    const r = await run(dir, server, ['pull'])
    expect(r.code).toBe(1)
    expect(r.err).toMatch(/^error: outputs\.appstore: .*\{locale\}/m)
    expect(readText(dir, 'mintage-lock.json')).toBe(before)
    expect(listFiles(dir).filter((p) => p.startsWith('fastlane/screenshots/') && !p.includes('/en-US/') && !p.includes('/ko/'))).toEqual([])
  })

  it('two repos different paths', async () => {
    const a = await pushed('pull-two')
    const b = makeRepo(server, 'pull-two', dirs)
    b.config.outputs = { 'readme-banner': 'img/{name}.png', favicon: 'static/icons/' }
    b.write(b.config)
    expect((await run(a.dir, server, ['pull'])).code).toBe(0)
    const rb = await run(b.dir, server, ['pull'])
    expect(rb.code, rb.err).toBe(0)

    const outs = await outputs('pull-two')
    expectLockMatches(a.dir, outs, ['readme-banner', 'appstore', 'favicon'])
    const lockB = expectLockMatches(b.dir, outs, ['readme-banner', 'favicon'])
    const banner = outs.find((o) => o.key.profile === 'readme-banner')!.files[0]!
    expect(lockB.files[`img/${banner.name.replace(/\.[^.]+$/, '')}.png`]?.hash).toBe(banner.hash)
    expect(Object.keys(lockB.files).every((p) => p.startsWith('img/') || p.startsWith('static/icons/'))).toBe(true)
    expect(existsSync(join(b.dir, BANNER))).toBe(false)

    // 한쪽에서 매핑을 바꿔 다시 받아도 다른 쪽의 파일과 잠금은 그대로다.
    const lockBText = readText(b.dir, 'mintage-lock.json')
    const filesB = listFiles(b.dir)
    delete (a.config.outputs as Record<string, string>).favicon
    a.write(a.config)
    expect((await run(a.dir, server, ['pull'])).code).toBe(0)
    expect(readText(b.dir, 'mintage-lock.json')).toBe(lockBText)
    expect(listFiles(b.dir)).toEqual(filesB)
    expect((await run(b.dir, server, ['pull', '--json'])).code).toBe(0)
    expect(readText(b.dir, 'mintage-lock.json')).toBe(lockBText)
  })

  it('bytes that do not match the server hash are never written', async () => {
    const { dir } = await pushed('pull-corrupt')
    expect((await run(dir, server, ['pull'])).code).toBe(0)
    const before = { file: hashOf(dir, BANNER), lock: readLock(dir)!.files[BANNER] }
    await editConfig(server, 'pull-corrupt', (c) => {
      const banner = (c.profiles as Profiles)['readme-banner']!
      banner.vars = { ...(banner.vars as object), title: 'Tote Notes 2' }
    })
    await waitJobs(server, 'pull-corrupt')
    const corrupt: typeof fetch = async (input, init) => {
      const res = await fetch(input, init)
      if (!String(input).includes('/blobs/')) return res
      const bytes = new Uint8Array(await res.arrayBuffer())
      return new Response(bytes.slice(0, -1), { status: res.status, headers: res.headers })
    }
    const r = await run(dir, server, ['pull'], corrupt)
    expect(r.code).toBe(1)
    expect(r.err).toContain(`hash mismatch for ${BANNER}`)
    expect(hashOf(dir, BANNER)).toBe(before.file)
    expect(readLock(dir)!.files[BANNER]).toEqual(before.lock)
  })

  it('deleted file is restored and reported', async () => {
    const { dir } = await pushed('pull-restored')
    expect((await run(dir, server, ['pull'])).code).toBe(0)
    const hash = readLock(dir)!.files[BANNER]!.hash
    rmSync(join(dir, BANNER))
    const r = await run(dir, server, ['pull'])
    expect(r.code, r.err).toBe(0)
    expect(r.out).toContain(`restored ${BANNER}`)
    expect(r.out).toContain('downloaded 1, removed 0,')
    expect(r.err).not.toContain('warning')
    expect(hashOf(dir, BANNER)).toBe(hash)
  })

  for (const [kind, block] of [
    ['EISDIR', (dir: string) => mkdirSync(join(dir, BANNER), { recursive: true })],
    ['ENOTDIR', (dir: string) => (mkdirSync(join(dir, 'docs'), { recursive: true }), writeFileSync(join(dir, 'docs/images'), 'a file'))],
  ] as const) {
    it(`${kind} target path fails only that file`, async () => {
      const project = `pull-${kind.toLowerCase()}`
      const { dir } = await pushed(project)
      block(dir)
      const r = await run(dir, server, ['pull'])
      expect(r.code).toBe(1)
      expect(r.err).toContain(`error: ${BANNER}:`)
      expect(r.err).not.toContain('unexpected')
      const lockFile = readLock(dir)!
      expect(lockFile.files[BANNER]).toBeUndefined()
      const others = (await outputs(project)).filter((o) => o.key.profile !== 'readme-banner').flatMap((o) => o.files)
      expect(Object.keys(lockFile.files).length).toBe(others.length)
      for (const [path, e] of Object.entries(lockFile.files)) expect(hashOf(dir, path)).toBe(e.hash)
    })
  }

  it('server-failed outputs are listed after the rest is pulled and exit 1', async () => {
    // 언어 변수가 빠지면 그 산출물은 서버에서 failed 가 된다.
    const repo = await pushed('pull-server-failed', (p) => {
      const shots = p.appstore!.shots as { vars: { title: Record<string, string> } }[]
      delete shots[0]!.vars.title.en
    })
    const outs = await outputs('pull-server-failed')
    const failed = outs.filter((o) => o.status === 'failed')
    expect(failed.length).toBeGreaterThan(0)

    const r = await run(repo.dir, server, ['pull'])
    expect(r.code).toBe(1)
    for (const o of failed) expect(r.err).toContain(`failed: ${o.id}: ${o.error}`)
    // 실패 목록은 받은 것을 다 쓴 뒤에 나온다.
    const done = outs.filter((o) => o.status === 'done')
    expect(done.length).toBeGreaterThan(0)
    expectLockMatches(repo.dir, outs, ['readme-banner', 'appstore', 'favicon'])

    const json = await run(repo.dir, server, ['pull', '--json'])
    expect(json.code).toBe(1)
    const res = JSON.parse(json.out) as { failedOutputs: { id: string; error: string | null }[] }
    expect(res.failedOutputs).toEqual(failed.map((o) => ({ id: o.id, error: o.error })))

    // 이 레포가 받지 않는 프로필의 실패는 종료 코드에 영향이 없다.
    delete (repo.config.outputs as Record<string, string>).appstore
    repo.write(repo.config)
    const unmapped = await run(repo.dir, server, ['pull'])
    expect(unmapped.code, unmapped.err).toBe(0)
    expect(unmapped.err).not.toContain('failed:')
  })

  it('partial failure keeps lock consistent', async () => {
    const { dir } = await pushed('pull-partial')
    const outs = await outputs('pull-partial')
    const broken = outs.find((o) => o.key.profile === 'readme-banner')!.files[0]!
    const failing: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.endsWith(`/blobs/${broken.hash}`)) {
        return new Response(JSON.stringify({ error: { code: 'internal', message: 'boom' } }), { status: 500 })
      }
      return fetch(input, init)
    }
    const r = await run(dir, server, ['pull'], failing)
    expect(r.code).toBe(1)
    expect(r.err).toContain(BANNER)
    expect(existsSync(join(dir, BANNER))).toBe(false)
    expect(listFiles(dir).filter((p) => p.includes('.mintage-tmp-'))).toEqual([])
    const lockFile = readLock(dir)!
    expect(lockFile.files[BANNER]).toBeUndefined()
    const others = outs.filter((o) => o.key.profile !== 'readme-banner').flatMap((o) => o.files)
    expect(Object.keys(lockFile.files).length).toBe(others.length)
    for (const [path, e] of Object.entries(lockFile.files)) expect(hashOf(dir, path)).toBe(e.hash)
  })
})
