import { execFile, execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { makeRepo, seedProject } from './helpers/repo.ts'
import { startTestServer, type TestServer } from './helpers/server.ts'

const CLI_DIR = join(dirname(fileURLToPath(import.meta.url)), '..')
const BUNDLE = join(CLI_DIR, 'dist/mintage.mjs')
const { version } = JSON.parse(readFileSync(join(CLI_DIR, 'package.json'), 'utf8')) as { version: string }

let server: TestServer
const dirs: string[] = []

/**
 * 번들을 별도 프로세스로 실행한다. 부모의 MINTAGE_* 환경은 넘기지 않는다.
 * 테스트 서버가 이 프로세스 안에서 돌므로 spawnSync 로 이벤트 루프를 막으면 교착된다 — 비동기로 기다린다.
 */
function cli(args: string[], cwd: string, env: Record<string, string> = {}) {
  const base = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('MINTAGE_')))
  return new Promise<{ status: number; stdout: string; stderr: string }>((resolve) => {
    execFile(process.execPath, [BUNDLE, ...args], { cwd, env: { ...base, ...env }, encoding: 'utf8' }, (err, stdout, stderr) => {
      const status = err ? (typeof err.code === 'number' ? err.code : -1) : 0
      resolve({ status, stdout, stderr })
    })
  })
}

beforeAll(async () => {
  execFileSync('pnpm', ['run', 'build'], { cwd: CLI_DIR, stdio: 'pipe' })
  server = await startTestServer()
}, 120_000)

afterAll(async () => {
  await server?.stop()
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
})

describe('npm package', () => {
  it('bundle starts with a shebang', () => {
    expect(readFileSync(BUNDLE, 'utf8').split('\n')[0]).toBe('#!/usr/bin/env node')
  })

  it('bundle leaves the renderer out', () => {
    const text = readFileSync(BUNDLE, 'utf8')
    for (const name of ['sharp', 'satori', 'resvg', 'fontkit']) expect(text, name).not.toContain(name)
  })

  it('presets runs from the bundle', async () => {
    const r = await cli(['presets'], tmpdir())
    expect(r.status, r.stderr).toBe(0)
    expect(r.stdout).toContain('1280×640')
  })

  it('--version prints the package version', async () => {
    const r = await cli(['--version'], tmpdir())
    expect(r.status, r.stderr).toBe(0)
    expect(r.stdout.trim()).toBe(version)
  })

  it('status talks to a real server', async () => {
    await seedProject(server, 'pkg-status')
    const { dir } = makeRepo(server, 'pkg-status', dirs)
    const cfg = mkdtempSync(join(tmpdir(), 'mintage-cli-cfg-'))
    dirs.push(cfg)
    const env = { MINTAGE_TOKEN: server.pushToken, XDG_CONFIG_HOME: cfg }
    const push = await cli(['push'], dir, env)
    expect(push.status, push.stderr).toBe(0)
    const r = await cli(['status', '--json'], dir, env)
    // pull 전이라 최신이 아니다(1). 서버와 말이 통했으면 JSON 이 나온다.
    expect(r.status, r.stderr).toBe(1)
    expect(JSON.parse(r.stdout)).toMatchObject({ upToDate: false })
  })

  it('LICENSE matches the repository root', () => {
    expect(readFileSync(join(CLI_DIR, 'LICENSE'), 'utf8')).toBe(readFileSync(join(CLI_DIR, '../../LICENSE'), 'utf8'))
  })

  it('ships the licenses of the packages inside the bundle', () => {
    const text = readFileSync(join(CLI_DIR, 'dist/THIRD-PARTY-LICENSES.txt'), 'utf8')
    expect(text.match(/^\S+@\d\S* \(.+\)$/gm)?.map((line) => line.split('@')[0])).toEqual(['commander', 'zod'])
    expect(text.match(/^Copyright \(c\)/gm)).toHaveLength(2)
  })

  it('npm pack ships only the bundle, the licenses, README and package.json', () => {
    // pnpm 이 넘긴 npm_config_* 는 npm 이 모르는 키라 경고를 낸다 — 넘기지 않는다.
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.toLowerCase().startsWith('npm_config_')))
    const out = execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: CLI_DIR, env, encoding: 'utf8' })
    const [info] = JSON.parse(out) as { files: { path: string }[] }[]
    expect(info?.files.map((f) => f.path).sort()).toEqual([
      'LICENSE',
      'README.md',
      'dist/THIRD-PARTY-LICENSES.txt',
      'dist/mintage.mjs',
      'package.json',
    ])
  })
})
