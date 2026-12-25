import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { runCli } from '../src/cli.ts'
import { saveToken } from '../src/credentials.ts'
import { CliError } from '../src/errors.ts'
import { findProject, loadProject, resolveServer } from '../src/project.ts'
import { testIo } from './helpers/io.ts'

const FIXTURES = new URL('../../../packages/core/test/fixtures/', import.meta.url)
const example = JSON.parse(readFileSync(new URL('repo-config.example.json', FIXTURES), 'utf8')) as Record<string, unknown>

const tmp = (): string => mkdtempSync(join(tmpdir(), 'mintage-cli-'))

function thrown(fn: () => unknown): CliError {
  try {
    fn()
  } catch (e) {
    if (e instanceof CliError) return e
    throw e
  }
  throw new Error('did not throw')
}

describe('findProject', () => {
  it('finds manifest upward', () => {
    const root = tmp()
    const a = join(root, 'a')
    mkdirSync(join(a, 'b', 'c'), { recursive: true })
    writeFileSync(join(a, 'mintage.json'), '{}')
    expect(findProject(join(a, 'b', 'c'))).toEqual({ root: a, manifestPath: join(a, 'mintage.json') })
  })

  it('stops at the git root', () => {
    const root = tmp()
    writeFileSync(join(root, 'mintage.json'), '{}')
    const repo = join(root, 'repo')
    mkdirSync(join(repo, '.git'), { recursive: true })
    mkdirSync(join(repo, 'sub'))
    const e = thrown(() => findProject(join(repo, 'sub')))
    expect(e.code).toBe(2)
    expect(e.message).toBe('mintage.json not found')
    expect(e.hint).toBe('run mintage init')
  })
})

describe('loadProject', () => {
  it('loads a valid manifest', () => {
    const dir = tmp()
    writeFileSync(join(dir, 'mintage.json'), JSON.stringify(example))
    const p = loadProject(dir)
    expect(p.root).toBe(dir)
    expect(p.repo.project).toBe(example.project)
    expect(p.repo.outputs).toEqual(example.outputs)
    expect(p.raw).toEqual(example)
  })

  it('invalid manifest exits 2 with issue lines', () => {
    const dir = tmp()
    writeFileSync(join(dir, 'mintage.json'), JSON.stringify({ ...example, project: 'Bad Slug', extra: 1 }))
    const e = thrown(() => loadProject(dir))
    expect(e.code).toBe(2)
    const lines = e.message.split('\n')
    expect(lines[0]).toContain('mintage.json')
    expect(lines.slice(1).length).toBeGreaterThan(0)
    for (const line of lines.slice(1)) expect(line).toMatch(/^ {2}\S*: .+/)
    expect(lines.some((l) => l.startsWith('  project: '))).toBe(true)
  })

  it('reports unparsable JSON as exit 2', () => {
    const dir = tmp()
    writeFileSync(join(dir, 'mintage.json'), '{ nope')
    expect(thrown(() => loadProject(dir)).code).toBe(2)
  })
})

describe('resolveServer', () => {
  const repo = { ...example, server: 'https://from-manifest.example.com/' } as never

  it('server precedence', () => {
    const home = tmp()
    saveToken('https://from-login.example.com', 'ms_x', { XDG_CONFIG_HOME: home })
    const env = { MINTAGE_SERVER: 'https://from-env.example.com', XDG_CONFIG_HOME: home }
    expect(resolveServer({ flag: 'https://from-flag.example.com//', repo, env })).toBe('https://from-flag.example.com')
    expect(resolveServer({ repo, env })).toBe('https://from-manifest.example.com')
    expect(resolveServer({ env })).toBe('https://from-env.example.com')
    // 마지막으로 로그인한 서버가 자격 파일의 기본 서버다.
    expect(resolveServer({ env: { XDG_CONFIG_HOME: home } })).toBe('https://from-login.example.com')
  })

  it('exits 2 without a server or with a non-http one', () => {
    const env = { XDG_CONFIG_HOME: tmp() }
    expect(thrown(() => resolveServer({ env })).code).toBe(2)
    expect(thrown(() => resolveServer({ flag: 'ftp://x', env })).code).toBe(2)
  })
})

describe('runCli', () => {
  it('prints the version and exits 0', async () => {
    const io = testIo(tmp())
    expect(await runCli(['--version'], io)).toBe(0)
    expect(io.out.join('')).toMatch(/^\d+\.\d+\.\d+\n$/)
  })

  it('exits 2 on an unknown option', async () => {
    const io = testIo(tmp())
    expect(await runCli(['--nope'], io)).toBe(2)
    expect(io.err.join('')).toContain('unknown option')
  })

  it('unexpected error has no stack unless MINTAGE_DEBUG', async () => {
    const boom = (io: ReturnType<typeof testIo>) => {
      io.stdout = () => {
        throw new Error('boom')
      }
      return io
    }
    const quiet = boom(testIo(tmp()))
    expect(await runCli(['--version'], quiet)).toBe(1)
    expect(quiet.err.join('')).toBe('error: unexpected: boom\n')

    const debug = boom(testIo(tmp(), { MINTAGE_DEBUG: '1' }))
    expect(await runCli(['--version'], debug)).toBe(1)
    const text = debug.err.join('')
    expect(text.startsWith('error: unexpected: boom\n')).toBe(true)
    expect(text).toContain('    at ')
  })
})
