import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { makeRepo, run, seedProject } from './helpers/repo.ts'
import { startTestServer, type TestServer } from './helpers/server.ts'

const BANNER = join(dirname(fileURLToPath(import.meta.url)), '../../../packages/core/src/template/builtin/banner-basic.json')

let server: TestServer
const dirs: string[] = []

beforeAll(async () => {
  server = await startTestServer({ worker: false })
})

afterAll(async () => {
  await server?.stop()
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
})

describe('template put', () => {
  it('template put then config set', async () => {
    await seedProject(server, 'tpl')
    const { dir } = makeRepo(server, 'tpl', dirs)
    expect((await run(dir, server, ['config', 'get', '--out', 'c.json'])).code).toBe(0)
    const file = JSON.parse(readFileSync(join(dir, 'c.json'), 'utf8')) as { config: { profiles: Record<string, unknown> } }
    file.config.profiles.hero = { preset: 'github/readme-banner', template: 'project/hero', locales: ['en'] }
    writeFileSync(join(dir, 'c.json'), JSON.stringify(file))

    // 템플릿을 올리기 전에는 설정이 그 이름을 가리킬 수 없다.
    const before = await run(dir, server, ['config', 'set', 'c.json'])
    expect(before.code).toBe(2)
    expect(before.err).toContain('project/hero')

    writeFileSync(join(dir, 'hero.json'), readFileSync(BANNER))
    const put = await run(dir, server, ['template', 'put', 'hero', 'hero.json'])
    expect(put.code, put.err).toBe(0)
    expect(put.out).toContain('uploaded template hero')

    const after = await run(dir, server, ['config', 'set', 'c.json'])
    expect(after.code, after.err).toBe(0)
    expect(after.out).toContain('+ profile hero')
  })

  it('template put invalid json exits 2', async () => {
    await seedProject(server, 'tpl-bad')
    const { dir } = makeRepo(server, 'tpl-bad', dirs)
    writeFileSync(join(dir, 'broken.json'), '{ nope')
    const r = await run(dir, server, ['template', 'put', 'hero', 'broken.json'])
    expect(r.code).toBe(2)
    expect(r.err).toContain('broken.json')
  })

  it('template put rejected by the server exits 2 with issues', async () => {
    await seedProject(server, 'tpl-invalid')
    const { dir } = makeRepo(server, 'tpl-invalid', dirs)
    writeFileSync(join(dir, 'odd.json'), JSON.stringify({ nope: true }))
    const r = await run(dir, server, ['template', 'put', 'hero', 'odd.json'])
    expect(r.code).toBe(2)
    expect(r.err).toMatch(/^ {2}\S*: /m)
  })

  it('template put rejects a bad name or a file outside the repo', async () => {
    await seedProject(server, 'tpl-name')
    const { dir } = makeRepo(server, 'tpl-name', dirs)
    writeFileSync(join(dir, 'hero.json'), readFileSync(BANNER))
    expect((await run(dir, server, ['template', 'put', 'Bad Name', 'hero.json'])).code).toBe(2)
    expect((await run(dir, server, ['template', 'put', 'hero', '../hero.json'])).code).toBe(2)
  })
})
