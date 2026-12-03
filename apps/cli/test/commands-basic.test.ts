import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { runCli } from '../src/cli.ts'
import { loadProject } from '../src/project.ts'
import { api, configVersion, seedProject, uploadSource } from './helpers/repo.ts'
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
  const readJson = (dir: string) => JSON.parse(readFileSync(join(dir, 'mintage.json'), 'utf8')) as Record<string, unknown>

  it('init writes new shape', async () => {
    const { dir, home } = tmp('acme')
    const io = testIo(dir, { XDG_CONFIG_HOME: home, MINTAGE_TOKEN: server.pushToken })
    expect(await runCli(['init', '--server', server.url], io)).toBe(0)
    const text = readFileSync(join(dir, 'mintage.json'), 'utf8')
    expect(text.endsWith('}\n')).toBe(true)
    expect(JSON.parse(text)).toEqual({ server: server.url, project: 'acme', sources: {}, outputs: {} })
    // 쓴 파일은 레포 설정으로 그대로 읽힌다.
    expect(loadProject(dir).repo.project).toBe('acme')
    expect(await configVersion(server, 'acme')).toBe(1)
  })

  it('init connects to existing project and suggests outputs', async () => {
    const version = await seedProject(server, 'linked')
    await uploadSource(server, 'linked', 'logo', 'logo.svg')
    for (const l of ['ko', 'en']) {
      await uploadSource(server, 'linked', 'screen-home', 'screen-portrait.png', l)
      await uploadSource(server, 'linked', 'screen-list', 'screen-portrait.png', l)
    }
    const { dir, home } = tmp('anything')
    const io = testIo(dir, { XDG_CONFIG_HOME: home, MINTAGE_TOKEN: server.pushToken })
    expect(await runCli(['init', '--server', server.url, '--project', 'linked'], io), io.err.join('')).toBe(0)
    expect(readJson(dir)).toEqual({
      server: server.url,
      project: 'linked',
      sources: {},
      outputs: {
        appstore: 'assets/appstore/{locale}/{device}-{shot}.png',
        favicon: 'assets/favicon/',
        'readme-banner': 'assets/readme-banner.png',
      },
    })
    expect(io.out.join('')).not.toContain('no outputs yet')
    expect(await configVersion(server, 'linked')).toBe(version)
  })

  it('init connects to an existing project with a read token', async () => {
    await seedProject(server, 'readonly-link')
    const issued = await api(server, 'POST', '/tokens', { name: 'reader', scope: 'read' })
    expect(issued.status).toBe(201)
    const token = ((await issued.json()) as { token: string }).token
    const { dir, home } = tmp('readonly-link')
    const io = testIo(dir, { XDG_CONFIG_HOME: home, MINTAGE_TOKEN: token })
    expect(await runCli(['init', '--server', server.url, '--project', 'readonly-link'], io), io.err.join('')).toBe(0)
    expect(readJson(dir).project).toBe('readonly-link')
  })

  it('init lists profiles without outputs', async () => {
    await seedProject(server, 'half')
    await uploadSource(server, 'half', 'logo', 'logo.svg')
    const { dir, home } = tmp('half')
    const io = testIo(dir, { XDG_CONFIG_HOME: home, MINTAGE_TOKEN: server.pushToken })
    expect(await runCli(['init', '--server', server.url], io), io.err.join('')).toBe(0)
    // appstore 는 화면 원본이 없어 전개되지 않았다.
    expect(Object.keys(readJson(dir).outputs as object).sort()).toEqual(['favicon', 'readme-banner'])
    expect(io.out.join('').split('\n')).toContain('no outputs yet: appstore')
  })

  it('init uses the server from the last login', async () => {
    const { dir, home } = tmp('logged')
    const login = testIo(dir, { XDG_CONFIG_HOME: home }, `${server.pushToken}\n`)
    expect(await runCli(['login', '--server', server.url, '--token-stdin'], login)).toBe(0)
    const io = testIo(dir, { XDG_CONFIG_HOME: home })
    expect(await runCli(['init'], io), io.err.join('')).toBe(0)
    expect(readJson(dir).server).toBe(server.url)
  })

  it('init refuses an existing mintage.json', async () => {
    const { dir, home } = tmp('keep')
    const original = `${JSON.stringify({ server: server.url, project: 'kept-one', sources: {}, outputs: {} }, null, 4)}\n`
    writeFileSync(join(dir, 'mintage.json'), original)
    const io = testIo(dir, { XDG_CONFIG_HOME: home, MINTAGE_TOKEN: server.pushToken })
    expect(await runCli(['init', '--project', 'other'], io)).toBe(2)
    expect(io.err.join('')).toContain('mintage.json already exists')
    expect(readFileSync(join(dir, 'mintage.json'), 'utf8')).toBe(original)
    expect((await api(server, 'GET', '/projects/other/config')).status).toBe(404)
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

/** 사용자 프리셋 파일의 preset 부분. 기본 템플릿은 원본 logo 하나를 쓴다. */
const presetDef = (title = 'Card') => ({
  title,
  localized: false,
  outputs: [{ name: 'card', width: 600, height: 300, format: 'png', alpha: true }],
  defaultTemplate: 'builtin/banner-basic',
})

describe('presets', () => {
  // 자격 파일의 기본 서버를 읽지 않도록 빈 설정 디렉터리를 준다.
  const offline = () => {
    const { dir, home } = tmp()
    return testIo(dir, { XDG_CONFIG_HOME: home })
  }

  it('presets offline shows built-in note', async () => {
    const io = offline()
    expect(await runCli(['presets'], io)).toBe(0)
    expect(io.out.join('')).toContain('1280×640')
    expect(io.err.join('')).toBe('built-in presets only (no server configured)\n')
  })

  it('presets --target filters', async () => {
    const io = offline()
    expect(await runCli(['presets', '--target', 'github'], io)).toBe(0)
    expect(io.out.join('')).toContain('[github]')
    expect(io.out.join('')).not.toContain('[favicon]')
  })

  it('presets --json parses', async () => {
    const io = offline()
    expect(await runCli(['presets', '--json'], io)).toBe(0)
    const list = JSON.parse(io.out.join('')) as { id: string }[]
    expect(list.length).toBeGreaterThan(0)
    expect(list[0]?.id).toBeTypeOf('string')
  })

  it('presets lists custom presets from server', async () => {
    const created = await api(server, 'PUT', '/presets/custom/listed', presetDef('Listed card'), { 'If-None-Match': '*' })
    expect(created.status).toBe(201)
    const { dir, home } = tmp()
    const io = testIo(dir, { XDG_CONFIG_HOME: home, MINTAGE_TOKEN: server.pushToken })
    expect(await runCli(['presets', '--server', server.url], io), io.err.join('')).toBe(0)
    expect(io.out.join('')).toContain('custom/listed')
    expect(io.out.join('')).toContain('1280×640')
    expect(io.err.join('')).toBe('')

    const json = testIo(dir, { XDG_CONFIG_HOME: home, MINTAGE_TOKEN: server.pushToken })
    expect(await runCli(['presets', '--server', server.url, '--json', '--target', 'custom'], json)).toBe(0)
    const ids = (JSON.parse(json.out.join('')) as { id: string }[]).map((p) => p.id)
    expect(ids).toContain('custom/listed')
    expect(ids).not.toContain('appstore')
  })
})

describe('preset', () => {
  const adminIo = (dir: string, home: string) => testIo(dir, { XDG_CONFIG_HOME: home, MINTAGE_TOKEN: server.adminToken })
  const writeJson = (path: string, v: unknown) => writeFileSync(path, `${JSON.stringify(v, null, 2)}\n`)
  const readJson = (path: string) => JSON.parse(readFileSync(path, 'utf8')) as { version?: number; preset: Record<string, unknown> }

  it('preset put create then update', async () => {
    const { dir, home } = tmp()
    writeJson(join(dir, 'new.json'), { preset: presetDef() })
    const put = adminIo(dir, home)
    expect(await runCli(['preset', 'put', 'card', 'new.json', '--server', server.url], put), put.err.join('')).toBe(0)
    expect(put.out.join('')).toContain('saved custom/card v1')

    const get = adminIo(dir, home)
    expect(await runCli(['preset', 'get', 'custom/card', '--out', 'card.json', '--server', server.url], get)).toBe(0)
    const file = readJson(join(dir, 'card.json'))
    expect(file).toEqual({ version: 1, preset: { ...presetDef(), sources: [] } })

    file.preset.title = 'Card 2'
    writeJson(join(dir, 'card.json'), file)
    const update = adminIo(dir, home)
    expect(await runCli(['preset', 'put', 'card', 'card.json', '--server', server.url], update), update.err.join('')).toBe(0)
    expect(update.out.join('')).toContain('saved custom/card v2')

    // 이미 있는 이름을 판 없이 만들려 하면 412 다.
    const again = adminIo(dir, home)
    expect(await runCli(['preset', 'put', 'card', 'new.json', '--server', server.url], again)).toBe(2)
  })

  it('preset get builtin has no version', async () => {
    const { dir, home } = tmp()
    const io = adminIo(dir, home)
    expect(await runCli(['preset', 'get', 'github/readme-banner', '--server', server.url], io)).toBe(0)
    const file = JSON.parse(io.out.join('')) as Record<string, unknown>
    expect(Object.keys(file)).toEqual(['preset'])
    const preset = file.preset as Record<string, unknown>
    for (const k of ['id', 'kind', 'version', 'target', 'builtin', 'usedBy']) expect(preset).not.toHaveProperty(k)
    expect(preset.title).toBeTypeOf('string')
  })

  it('preset get of a built-in bundle preset exits 2', async () => {
    const { dir, home } = tmp()
    for (const id of ['favicon', 'logo']) {
      const io = adminIo(dir, home)
      expect(await runCli(['preset', 'get', id, '--server', server.url], io)).toBe(2)
      expect(io.err.join('')).toContain('built-in bundle presets cannot be cloned')
      expect(io.out.join('')).toBe('')
    }
  })

  it('preset put stale version exits 2', async () => {
    const { dir, home } = tmp()
    writeJson(join(dir, 'a.json'), { preset: presetDef() })
    expect(await runCli(['preset', 'put', 'stale', 'a.json', '--server', server.url], adminIo(dir, home))).toBe(0)
    writeJson(join(dir, 'b.json'), { version: 1, preset: presetDef('B') })
    expect(await runCli(['preset', 'put', 'stale', 'b.json', '--server', server.url], adminIo(dir, home))).toBe(0)
    writeJson(join(dir, 'c.json'), { version: 1, preset: presetDef('C') })
    const io = adminIo(dir, home)
    expect(await runCli(['preset', 'put', 'stale', 'c.json', '--server', server.url], io)).toBe(2)
    expect(io.err.join('')).toContain('v2')
    const now = (await (await api(server, 'GET', '/presets/custom/stale')).json()) as { version: number; preset: { title: string } }
    expect(now).toMatchObject({ version: 2, preset: { title: 'B' } })
  })

  it('preset rm in use exits 2 with usedBy', async () => {
    const { dir, home } = tmp()
    writeJson(join(dir, 'p.json'), { preset: presetDef() })
    expect(await runCli(['preset', 'put', 'inuse', 'p.json', '--server', server.url], adminIo(dir, home))).toBe(0)
    await seedProject(server, 'preset-user', { locales: ['en'], profiles: { cards: { preset: 'custom/inuse' } } })

    const io = adminIo(dir, home)
    expect(await runCli(['preset', 'rm', 'inuse', '--server', server.url], io)).toBe(2)
    expect(io.err.join('')).toContain('preset-user: profile cards')
    expect((await api(server, 'GET', '/presets/custom/inuse')).status).toBe(200)

    writeJson(join(dir, 'q.json'), { preset: presetDef() })
    expect(await runCli(['preset', 'put', 'unused', 'q.json', '--server', server.url], adminIo(dir, home))).toBe(0)
    const rm = adminIo(dir, home)
    expect(await runCli(['preset', 'rm', 'unused', '--server', server.url], rm)).toBe(0)
    expect(rm.out.join('')).toContain('removed custom/unused')
    expect((await api(server, 'GET', '/presets/custom/unused')).status).toBe(404)
  })

  it('preset put breaking a config exits 2 with the project', async () => {
    const { dir, home } = tmp()
    writeJson(join(dir, 'p.json'), {
      preset: { ...presetDef(), devices: { a: { title: 'A', width: 10, height: 10 }, b: { title: 'B', width: 20, height: 20 } } },
    })
    const first = adminIo(dir, home)
    expect(await runCli(['preset', 'put', 'devs', 'p.json', '--server', server.url], first), first.err.join('')).toBe(0)
    await seedProject(server, 'dev-user', { locales: ['en'], profiles: { pics: { preset: 'custom/devs', devices: ['b'] } } })
    writeJson(join(dir, 'p.json'), { version: 1, preset: { ...presetDef(), devices: { a: { title: 'A', width: 10, height: 10 } } } })
    const io = adminIo(dir, home)
    expect(await runCli(['preset', 'put', 'devs', 'p.json', '--server', server.url], io)).toBe(2)
    expect(io.err.join('')).toContain('dev-user')
    expect(io.err.join('')).toContain('profiles.pics.devices.0')
  })
})
