import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { diffConfig } from '../src/config-diff.ts'
import { configVersion, makeRepo, projectConfig, run, seedProject } from './helpers/repo.ts'
import { startTestServer, type TestServer } from './helpers/server.ts'

let server: TestServer
const dirs: string[] = []

beforeAll(async () => {
  server = await startTestServer({ worker: false })
})

afterAll(async () => {
  await server?.stop()
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
})

type ConfigFile = { version: number; config: Record<string, unknown> }
const readFile = (dir: string, name: string) => JSON.parse(readFileSync(join(dir, name), 'utf8')) as ConfigFile
const writeFile = (dir: string, name: string, v: unknown) => writeFileSync(join(dir, name), `${JSON.stringify(v, null, 2)}\n`)

async function repoWithConfig(project: string): Promise<{ dir: string; version: number }> {
  const version = await seedProject(server, project)
  return { dir: makeRepo(server, project, dirs).dir, version }
}

describe('config get', () => {
  it('config get --out writes version and config', async () => {
    const { dir, version } = await repoWithConfig('get-out')
    const r = await run(dir, server, ['config', 'get', '--out', 'server-config.json'])
    expect(r.code, r.err).toBe(0)
    const text = readFileSync(join(dir, 'server-config.json'), 'utf8')
    expect(text).toBe(`${JSON.stringify({ version, config: projectConfig() }, null, 2)}\n`)
    expect(r.out).toContain(`version ${version}`)
  })

  it('config get prints the config to stdout', async () => {
    const { dir, version } = await repoWithConfig('get-stdout')
    const r = await run(dir, server, ['config', 'get'])
    expect(r.code, r.err).toBe(0)
    expect(JSON.parse(r.out)).toEqual({ version, config: projectConfig() })
  })

  it('config get --out outside the repo exits 2', async () => {
    const { dir } = await repoWithConfig('get-outside')
    const r = await run(dir, server, ['config', 'get', '--out', '../escape.json'])
    expect(r.code).toBe(2)
  })
})

describe('config set', () => {
  it('config set requires version', async () => {
    const { dir, version } = await repoWithConfig('set-noversion')
    writeFile(dir, 'bare.json', projectConfig())
    const bare = await run(dir, server, ['config', 'set', 'bare.json'])
    expect(bare.code).toBe(2)
    expect(bare.err).toContain('config file has no version; run mintage config get --out <file>')
    writeFile(dir, 'noversion.json', { config: projectConfig() })
    expect((await run(dir, server, ['config', 'set', 'noversion.json'])).code).toBe(2)
    writeFile(dir, 'badversion.json', { version: '2', config: projectConfig() })
    expect((await run(dir, server, ['config', 'set', 'badversion.json'])).code).toBe(2)
    expect(await configVersion(server, 'set-noversion')).toBe(version)
  })

  it('config set prints diff then saves', async () => {
    const { dir, version } = await repoWithConfig('set-diff')
    expect((await run(dir, server, ['config', 'get', '--out', 'c.json'])).code).toBe(0)
    const file = readFile(dir, 'c.json')
    const profiles = file.config.profiles as Record<string, Record<string, unknown>>
    delete profiles.favicon
    profiles['readme-banner']!.vars = { title: 'Tote Notes 2' }
    profiles.banner2 = { ...profiles['readme-banner']! }
    file.config.locales = ['ko', 'en', 'ja']
    writeFile(dir, 'c.json', file)

    const r = await run(dir, server, ['config', 'set', 'c.json'])
    expect(r.code, r.err).toBe(0)
    const lines = r.out.split('\n')
    expect(lines).toContain('+ profile banner2')
    expect(lines).toContain('- profile favicon')
    expect(lines).toContain('~ profile readme-banner')
    expect(lines).toContain('~ locales')
    expect(lines).not.toContain('~ profile appstore')
    expect(lines).toContain(`saved version ${version + 1}`)
    expect(r.out).toMatch(/^outputs \d+, queued \d+, unchanged \d+, failed \d+, removed \d+$/m)
    expect(await configVersion(server, 'set-diff')).toBe(version + 1)
  })

  it('config set stale version exits 2 with hint', async () => {
    const { dir, version } = await repoWithConfig('set-stale')
    expect((await run(dir, server, ['config', 'get', '--out', 'a.json'])).code).toBe(0)
    expect((await run(dir, server, ['config', 'get', '--out', 'b.json'])).code).toBe(0)
    const a = readFile(dir, 'a.json')
    a.config.locales = ['ko', 'en', 'ja']
    writeFile(dir, 'a.json', a)
    const saved = await run(dir, server, ['config', 'set', 'a.json'])
    expect(saved.code, saved.err).toBe(0)

    const b = readFile(dir, 'b.json')
    b.config.locales = ['ko', 'en', 'zh-Hans']
    writeFile(dir, 'b.json', b)
    const r = await run(dir, server, ['config', 'set', 'b.json'])
    expect(r.code).toBe(2)
    expect(r.err).toContain(`v${version + 1}`)
    expect(r.err).toContain('hint: run mintage config get --out <file>, edit, then set again')
    expect(await configVersion(server, 'set-stale')).toBe(version + 1)
  })

  it('config set stale version prints no diff', async () => {
    const { dir } = await repoWithConfig('set-stale-nodiff')
    expect((await run(dir, server, ['config', 'get', '--out', 'a.json'])).code).toBe(0)
    expect((await run(dir, server, ['config', 'get', '--out', 'b.json'])).code).toBe(0)
    const a = readFile(dir, 'a.json')
    a.config.locales = ['ko', 'en', 'ja']
    writeFile(dir, 'a.json', a)
    expect((await run(dir, server, ['config', 'set', 'a.json'])).code).toBe(0)

    // b 는 낡은 판이라 서버와 다른 것이 많다 — 그 차이는 b 를 쓴 사람의 변경이 아니다.
    const r = await run(dir, server, ['config', 'set', 'b.json'])
    expect(r.code).toBe(2)
    expect(r.out).toBe('')
    expect(r.err).toContain('version conflict')
    expect(r.err).toContain('hint: run mintage config get --out <file>, edit, then set again')
  })

  it('config set invalid config exits 2 with issues', async () => {
    const { dir, version } = await repoWithConfig('set-invalid')
    expect((await run(dir, server, ['config', 'get', '--out', 'c.json'])).code).toBe(0)
    const file = readFile(dir, 'c.json')
    file.config.locales = []
    writeFile(dir, 'c.json', file)
    const r = await run(dir, server, ['config', 'set', 'c.json'])
    expect(r.code).toBe(2)
    expect(r.err).toMatch(/^ {2}locales: /m)
    expect(await configVersion(server, 'set-invalid')).toBe(version)
  })
})

describe('diffConfig', () => {
  const base = { locales: ['en'], profiles: { a: { preset: 'favicon' } } }

  it('ignores key order', () => {
    const after = { profiles: { a: { preset: 'favicon' } }, locales: ['en'] }
    expect(diffConfig(base, after)).toEqual({ added: [], removed: [], changed: [], other: [] })
  })

  it('reports other top-level fields', () => {
    const after = { ...base, locales: ['en', 'ko'], defaultLocale: 'en' }
    expect(diffConfig(base, after)).toEqual({ added: [], removed: [], changed: [], other: ['defaultLocale', 'locales'] })
  })
})
