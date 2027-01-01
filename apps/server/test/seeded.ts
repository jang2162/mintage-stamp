import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect } from 'vitest'
import { createApp } from '../src/app.ts'
import type { AppDeps } from '../src/app.ts'
import { BlobStorage } from '../src/blobs.ts'
import { loadConfig } from '../src/config.ts'
import { JobQueue } from '../src/worker.ts'
import { serverDb } from './pg.ts'
import { SECRET } from './env.ts'

const FIXTURES = new URL('../../../packages/core/test/fixtures/', import.meta.url)
const file = (path: string) => new Uint8Array(readFileSync(new URL(path, FIXTURES)))

export const ADMIN = 's'.repeat(32)
export const PNG = file('images/logo.png')
export const PRESET = {
  title: 'Card',
  localized: false,
  outputs: [{ name: 'card', width: 600, height: 300, format: 'png', alpha: true }],
  defaultTemplate: 'builtin/og-basic',
}
export const CONFIG = {
  locales: ['en'],
  profiles: {
    f: { preset: 'favicon', sources: { icon: 'logo' } },
    card: { preset: 'custom/card', template: 'project/hero', vars: { title: 'Demo' } },
  },
}
export const TEMPLATE = { size: [600, 300], layers: [{ type: 'rect', fill: '#ffffff' }] }

type Init = { token?: string | null; json?: unknown; bytes?: Uint8Array; headers?: Record<string, string> }

/** 기본 조직에 모든 종류의 자료가 하나씩 있는 앱. params 는 라우트의 자리를 실제로 있는 것으로 채운다. */
export async function seeded(over: Partial<AppDeps> = {}) {
  const config = loadConfig({ AUTH_SECRET: SECRET, PUBLIC_URL: 'https://stamp.example.com' })
  const db = await serverDb({ admin: ADMIN })
  const blobs = new BlobStorage(mkdtempSync(join(tmpdir(), 'mintage-seeded-')))
  const generate = async () => [{ name: 'out.png', bytes: PNG, contentType: 'image/png' }]
  const queue = new JobQueue({ db, blobs, concurrency: 1, generate })
  const deps = { config, db, blobs, queue, ...over }
  const app = createApp(deps)

  const call = async (method: string, path: string, init: Init = {}, target = app): Promise<Response> => {
    const headers: Record<string, string> = { ...init.headers }
    if (init.token !== null) headers.Authorization = `Bearer ${init.token ?? ADMIN}`
    if (init.json !== undefined) headers['content-type'] = 'application/json'
    const body = init.json !== undefined ? JSON.stringify(init.json) : (init.bytes as BodyInit | undefined)
    return target.request(path, { method, headers, body })
  }
  const ok = async (method: string, path: string, init?: Init) => {
    const res = await call(method, `/api/v1${path}`, init)
    expect(res.status, `${method} ${path} ${await res.clone().text()}`).toBeLessThan(300)
    return res.status === 204 ? undefined : ((await res.json()) as any)
  }

  await ok('PUT', '/projects/demo')
  await ok('PUT', '/projects/demo/sources/logo', { bytes: PNG })
  const asset = await ok('PUT', '/projects/demo/assets', { bytes: PNG })
  await ok('PUT', '/projects/demo/templates/hero', { json: TEMPLATE, headers: { 'If-None-Match': '*' } })
  await ok('PUT', '/presets/custom/card', { json: PRESET, headers: { 'If-None-Match': '*' } })
  const font = await ok('PUT', '/fonts/Inter', { bytes: file('fonts/inter-latin-400-normal.woff') })
  await ok('PUT', '/projects/demo/config', { json: CONFIG, headers: { 'If-Match': '"v1"' } })
  await queue.start()
  await queue.drain()
  await queue.stop()
  const outputs = (await ok('GET', '/projects/demo/outputs')) as { id: string; status: string }[]
  expect(outputs.map((o) => o.status)).toEqual(['done', 'done'])

  const issue = async (scope: 'read' | 'push', project?: string): Promise<string> =>
    (await ok('POST', '/tokens', { json: { name: scope, scope, project } })).token

  /** 라우트의 자리를 채운다. `:name` 은 앞의 리소스에 따라 뜻이 다르다. */
  const fill = (route: string, orgSlug = 'default'): string => {
    const names: [RegExp, string][] = [
      [/\/builtin\/:name/, '/builtin/og-basic'],
      [/\/custom\/:name/, '/custom/card'],
      [/\/templates\/:name/, '/templates/hero'],
      [/\/fonts\/:name/, '/fonts/Inter'],
      [/\/fonts\/:hash/, `/fonts/${font.hash}`],
      [/:hash/, asset.hash],
      [/\/presets\/:id/, '/presets/favicon'],
      [/\/outputs\/:id\/files/, `/outputs/${encodeURIComponent(outputs[0]!.id)}/files?name=out.png`],
      [/:slot/, 'logo'],
      [/\/versions\/:v/, '/versions/1'],
      [/:orgSlug/, orgSlug],
      [/:p(?=\/|$)/, 'demo'],
    ]
    const path = names.reduce((p, [pattern, value]) => p.replace(pattern, value), route)
    if (path.includes('/:')) throw new Error(`채우지 못한 자리가 있다: ${path}`)
    return path
  }
  return { app, deps, db, blobs, queue, call, ok, issue, fill, font, asset, outputs }
}

/** 앱에 등록된 라우트(`GET /path`). 미들웨어는 뺀다. */
export const routesOf = (app: { routes: { method: string; path: string }[] }, prefix: string): string[] => [
  ...new Set(app.routes.filter((r) => r.method !== 'ALL' && r.path.startsWith(prefix)).map((r) => `${r.method} ${r.path}`)),
]

export const NEW = '/api/v1/orgs/:orgSlug/'
/** 옛 주소 가운데 조직 데이터의 것. */
export const oldRoutes = (app: { routes: { method: string; path: string }[] }): string[] =>
  routesOf(app, '/api/v1/').filter((r) => !/ \/api\/v1\/(orgs|tokens|health)(\/|$)/.test(r))
