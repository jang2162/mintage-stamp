import { copyFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { api, configVersion, IMAGES, makeRepo, run, seedProject } from './helpers/repo.ts'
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

type PushJson = { uploaded: { slot: string; locale: string }[] }

async function push(dir: string, json = true) {
  return run(dir, server, json ? ['push', '--json'] : ['push'])
}

describe('push', () => {
  it('push uploads sources only', async () => {
    const version = await seedProject(server, 'push-first')
    const { dir } = makeRepo(server, 'push-first', dirs)
    const r = await push(dir)
    expect(r.code, r.err).toBe(0)
    const res = JSON.parse(r.out) as PushJson
    expect(Object.keys(res)).toEqual(['uploaded'])
    expect(res.uploaded.map((u) => `${u.slot}[${u.locale}]`).sort()).toEqual([
      'logo[*]',
      'screen-home[en]',
      'screen-home[ko]',
      'screen-list[en]',
      'screen-list[ko]',
    ])
    // 설정은 서버가 정본이다 — push 는 판을 늘리지 않는다.
    expect(await configVersion(server, 'push-first')).toBe(version)
  })

  it('push prints one line per uploaded source', async () => {
    await seedProject(server, 'push-text')
    const { dir } = makeRepo(server, 'push-text', dirs)
    const r = await push(dir, false)
    expect(r.code, r.err).toBe(0)
    expect(r.out.split('\n').filter(Boolean).sort()).toEqual([
      'uploaded source logo[*]',
      'uploaded source screen-home[en]',
      'uploaded source screen-home[ko]',
      'uploaded source screen-list[en]',
      'uploaded source screen-list[ko]',
    ])
  })

  it('second push uploads nothing', async () => {
    await seedProject(server, 'push-second')
    const { dir } = makeRepo(server, 'push-second', dirs)
    expect((await push(dir)).code).toBe(0)
    const r = await push(dir)
    expect(r.code, r.err).toBe(0)
    expect((JSON.parse(r.out) as PushJson).uploaded).toEqual([])
  })

  it('changed source uploads only that one', async () => {
    await seedProject(server, 'push-changed')
    const { dir } = makeRepo(server, 'push-changed', dirs)
    expect((await push(dir)).code).toBe(0)
    copyFileSync(join(IMAGES, 'wide.png'), join(dir, 'temp/captures/en/list.png'))
    const r = await push(dir)
    expect(r.code, r.err).toBe(0)
    expect((JSON.parse(r.out) as PushJson).uploaded).toEqual([{ slot: 'screen-list', locale: 'en' }])
  })

  it('push creates a missing project with the default config', async () => {
    const { dir } = makeRepo(server, 'push-new', dirs)
    expect((await push(dir)).code).toBe(0)
    const config = (await (await api(server, 'GET', '/projects/push-new/config')).json()) as unknown
    expect(config).toEqual({ version: 1, config: { locales: ['en'], defaultLocale: 'en', profiles: {} } })
  })

  it('missing source file exits 2', async () => {
    const { dir } = makeRepo(server, 'push-missing', dirs)
    rmSync(join(dir, 'temp/captures/ko/list.png'))
    const r = await push(dir, false)
    expect(r.code).toBe(2)
    expect(r.err).toContain('source file missing: screen-list[ko] temp/captures/ko/list.png')
  })
})
