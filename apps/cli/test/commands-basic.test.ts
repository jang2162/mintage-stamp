import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { runCli } from '../src/cli.ts'
import { startTestServer, type TestServer } from './helpers/server.ts'
import { testIo } from './helpers/io.ts'

let server: TestServer
const dirs: string[] = []

beforeAll(async () => {
  server = await startTestServer({ worker: false })
})

afterAll(async () => {
  await server?.stop()
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
})

function tmp(name = 'work'): { dir: string; home: string } {
  const base = mkdtempSync(join(tmpdir(), 'mintage-cli-basic-'))
  dirs.push(base)
  const dir = join(base, name)
  mkdirSync(dir)
  return { dir, home: join(base, 'home') }
}

const credFile = (home: string) => join(home, 'mintage', 'credentials.json')

describe('login', () => {
  it('login saves token after verification', async () => {
    const { dir, home } = tmp()
    const io = testIo(dir, { XDG_CONFIG_HOME: home }, `${server.pushToken}\n`)
    expect(await runCli(['login', '--server', server.url, '--token-stdin'], io)).toBe(0)
    expect(io.out.join('')).toContain(`logged in to ${server.url}`)
    const saved = JSON.parse(readFileSync(credFile(home), 'utf8')) as { servers: Record<string, { token: string }> }
    expect(saved.servers[server.url]?.token).toBe(server.pushToken)
    expect(statSync(credFile(home)).mode & 0o777).toBe(0o600)
    expect(io.out.join('') + io.err.join('')).not.toContain(server.pushToken)
  })

  it('login rejects bad token and saves nothing', async () => {
    const { dir, home } = tmp()
    const io = testIo(dir, { XDG_CONFIG_HOME: home }, 'ms_wrong\n')
    expect(await runCli(['login', '--server', server.url, '--token-stdin'], io)).toBe(2)
    expect(existsSync(credFile(home))).toBe(false)
    expect(io.err.join('')).not.toContain('ms_wrong')
  })

  it('login reads interactively through stdin without the flag', async () => {
    const { dir, home } = tmp()
    const io = testIo(dir, { XDG_CONFIG_HOME: home }, `${server.pushToken}\n`)
    // 터미널은 EOF 가 오지 않는다 — 한 줄로 끝나야 하므로 stdin 전체 읽기는 막아 둔다.
    io.readStdin = () => Promise.reject(new Error('readStdin must not be used interactively'))
    expect(await runCli(['login', '--server', server.url], io)).toBe(0)
    expect(io.err.join('')).toContain(`Token for ${server.url}`)
    expect(existsSync(credFile(home))).toBe(true)
  })

  it('login with an empty token exits 2', async () => {
    const { dir, home } = tmp()
    const io = testIo(dir, { XDG_CONFIG_HOME: home }, '\n')
    expect(await runCli(['login', '--server', server.url, '--token-stdin'], io)).toBe(2)
  })
})

describe('init', () => {
  it('init writes skeleton and registers project', async () => {
    const { dir, home } = tmp('acme')
    const io = testIo(dir, { XDG_CONFIG_HOME: home, MINTAGE_TOKEN: server.pushToken })
    expect(await runCli(['init', '--server', server.url], io)).toBe(0)
    const text = readFileSync(join(dir, 'mintage.json'), 'utf8')
    expect(text.endsWith('}\n')).toBe(true)
    expect(JSON.parse(text)).toEqual({
      server: server.url,
      project: 'acme',
      locales: ['en'],
      defaultLocale: 'en',
      sources: {},
      profiles: {},
    })
    const res = await fetch(`${server.url}/api/v1/projects/acme/sources`, { headers: { Authorization: `Bearer ${server.pushToken}` } })
    expect(res.status).toBe(200)
  })

  it('init keeps existing manifest', async () => {
    const { dir, home } = tmp('keep')
    const original = `${JSON.stringify({ server: server.url, project: 'kept-one', locales: ['en'], defaultLocale: 'en', sources: {}, profiles: {} }, null, 4)}\n`
    writeFileSync(join(dir, 'mintage.json'), original)
    const io = testIo(dir, { XDG_CONFIG_HOME: home, MINTAGE_TOKEN: server.pushToken })
    expect(await runCli(['init', '--project', 'other'], io)).toBe(0)
    expect(readFileSync(join(dir, 'mintage.json'), 'utf8')).toBe(original)
    const res = await fetch(`${server.url}/api/v1/projects/kept-one/sources`, { headers: { Authorization: `Bearer ${server.pushToken}` } })
    expect(res.status).toBe(200)
  })

  it('init slug from directory name', async () => {
    const { dir, home } = tmp('My App!')
    const io = testIo(dir, { XDG_CONFIG_HOME: home, MINTAGE_TOKEN: server.pushToken })
    expect(await runCli(['init', '--server', server.url], io)).toBe(0)
    expect((JSON.parse(readFileSync(join(dir, 'mintage.json'), 'utf8')) as { project: string }).project).toBe('my-app')
  })

  it('init exits 2 with a --project hint when no slug can be made', async () => {
    const { dir, home } = tmp('!!!')
    const io = testIo(dir, { XDG_CONFIG_HOME: home, MINTAGE_TOKEN: server.pushToken })
    expect(await runCli(['init', '--server', server.url], io)).toBe(2)
    expect(io.err.join('')).toContain('--project')
    expect(existsSync(join(dir, 'mintage.json'))).toBe(false)
  })
})

describe('presets', () => {
  it('presets table offline', async () => {
    const io = testIo(tmp().dir)
    expect(await runCli(['presets'], io)).toBe(0)
    expect(io.out.join('')).toContain('1280×640')
  })

  it('presets --target filters', async () => {
    const io = testIo(tmp().dir)
    expect(await runCli(['presets', '--target', 'github'], io)).toBe(0)
    expect(io.out.join('')).toContain('[github]')
    expect(io.out.join('')).not.toContain('[favicon]')
  })

  it('presets --json parses', async () => {
    const io = testIo(tmp().dir)
    expect(await runCli(['presets', '--json'], io)).toBe(0)
    const list = JSON.parse(io.out.join('')) as { id: string }[]
    expect(list.length).toBeGreaterThan(0)
    expect(list[0]?.id).toBeTypeOf('string')
  })
})
