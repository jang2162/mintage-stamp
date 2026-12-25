import { describe, expect, it, vi } from 'vitest'
import type { Db } from '../src/db.ts'
import { onDb, rows } from './pg.ts'
import * as repo from './repo.ts'
import { CONFIG, NEW, PNG, PRESET, routesOf, seeded, TEMPLATE } from './seeded.ts'

/** 0.1.0 의 코드 → 새 코드. 여기 없는 것은 이름이 같다. */
const CODES: Record<string, string> = {
  invalid_request: 'validation_failed',
  unauthorized: 'unauthenticated',
  forbidden: 'permission_denied',
  busy: 'unavailable',
  internal: 'internal_error',
}

/** 같은 라우트의 새 주소와 옛 주소. */
const both = (path: string): [string, string] => [`/api/v1/orgs/default${path}`, `/api/v1${path}`]
type Json = Record<string, any>

describe('successful answers', () => {
  it('every GET answers the same data at both addresses', async () => {
    const env = await seeded()
    const routes = routesOf(env.app, NEW).filter((r) => r.startsWith('GET '))
    expect(routes.length).toBeGreaterThan(20)
    let lists = 0
    for (const route of routes) {
      const path = env.fill(route.slice(4)).slice('/api/v1/orgs/default'.length)
      const [now, old] = await Promise.all(both(path).map((p) => env.call('GET', p)))
      expect([now!.status, old!.status], path).toEqual([200, 200])
      for (const header of ['content-type', 'etag', 'cache-control', 'content-security-policy', 'content-disposition']) {
        expect(now!.headers.get(header), `${path} ${header}`).toBe(old!.headers.get(header))
      }
      expect(old!.headers.get('deprecation'), path).toMatch(/^@\d+$/)
      expect(old!.headers.get('link'), path).toContain(`</api/v1/orgs/default${path.split('?')[0]}>; rel="successor-version"`)
      expect(now!.headers.get('deprecation'), path).toBeNull()
      if (!now!.headers.get('content-type')!.includes('json')) {
        expect(Buffer.from(await now!.arrayBuffer()).equals(Buffer.from(await old!.arrayBuffer())), path).toBe(true)
        continue
      }
      const [a, b] = [await now!.json(), await old!.json()]
      if (Array.isArray(b)) lists++
      expect(a, path).toEqual(Array.isArray(b) ? { data: b, nextCursor: null } : b)
    }
    expect(lists).toBe(10)
  })

  it('session, tokens and health are not deprecated', async () => {
    const env = await seeded()
    for (const path of ['/api/v1/session', '/api/v1/tokens', '/api/v1/health']) {
      expect((await env.call('GET', path)).headers.get('deprecation'), path).toBeNull()
    }
    expect(await (await env.call('GET', '/api/v1/health')).json()).toMatchObject({ api: 1, orgPaths: true })
  })
})

describe('growing lists', () => {
  const P = 'demo'
  type Add = (db: Db, i: number, hash: string) => Promise<unknown>
  const lists: [path: string, total: number, add: Add][] = [
    ['/config/versions', 13, (db) => onDb(repo.configs).insert(db, P, JSON.stringify(CONFIG), null)],
    ['/templates/hero/versions', 12, (db, _, hash) => onDb(repo.templates).put(db, P, 'hero', hash)],
    [
      '/sources/logo/versions',
      12,
      (db, i, hash) =>
        onDb(repo.sources).put(db, { project: P, slot: 'logo', locale: i % 2 ? 'ko' : '*', hash, contentType: 'image/png', size: i }),
    ],
    ['/assets', 12, (db, i, hash) => onDb(repo.assets).put(db, P, { hash, contentType: 'image/png', size: i })],
  ]

  // 목록마다 시험을 나누고 읽기는 함께 보낸다. 한 시험에서 차례로 보내면 바쁜 컴퓨터에서 시간 제한을 넘긴다.
  it.each(lists)('following nextCursor gives exactly the old list: %s', async (path, total, add) => {
    const env = await seeded()
    for (let i = 0; i < 11; i++) await add(env.db, i, i.toString(16).padStart(64, '0'))
    // 같은 시각에 올린 것이 쪽의 경계에 걸려도 빠지거나 겹치지 않는다.
    await rows(env.db, `UPDATE sources SET created_at = '2026-01-01T00:00:00.123Z' WHERE version > 2`)
    await rows(env.db, `UPDATE assets SET created_at = '2026-01-01T00:00:00.123Z' WHERE size > 2 AND size < 9`)

    const [now, old] = both(`/projects/${P}${path}`)
    const all = (await (await env.call('GET', old)).json()) as unknown[]
    expect(all).toHaveLength(total)
    const follow = async (limit: number) => {
      const seen: unknown[] = []
      let cursor: string | null = null
      do {
        const query: string = cursor === null ? '' : `&cursor=${encodeURIComponent(cursor)}`
        const page = (await (await env.call('GET', `${now}?limit=${limit}${query}`)).json()) as {
          data: unknown[]
          nextCursor: string | null
        }
        expect(page.data.length).toBeGreaterThan(0)
        expect(page.data.length).toBeLessThanOrEqual(limit)
        seen.push(...page.data)
        cursor = page.nextCursor
      } while (cursor !== null)
      expect(seen, `limit=${limit}`).toEqual(all)
    }
    const refuse = async (query: string) => {
      const res = await env.call('GET', `${now}?${query}`)
      expect(res.status, query).toBe(400)
      expect(((await res.json()) as Json).code).toBe('validation_failed')
    }
    await Promise.all([...[1, 5, 12, 13, 200].map(follow), ...['limit=0', 'limit=201', 'limit=x', 'cursor=;--', 'cursor='].map(refuse)])
    // 옛 주소는 모르는 쿼리를 무시한다.
    expect(await (await env.call('GET', `${old}?limit=1`)).json()).toEqual(all)
  })
})

describe('errors', () => {
  it('carry the same status, code and details at both addresses', async () => {
    const env = await seeded()
    const read = await env.issue('read')
    const push = await env.issue('push')
    await env.ok('PUT', '/projects/other')
    const other = await env.issue('push', 'other')
    const match = (v: string) => ({ 'If-Match': v })
    const big = new Uint8Array(20 * 1024 * 1024 + 1)
    const render = { template: TEMPLATE, profile: 'card' }
    type Case = [string, string, string, Parameters<typeof env.call>[2]?]
    const cases: Case[] = [
      ['401 unauthorized', 'GET', '/projects', { token: null }],
      ['401 unauthorized', 'GET', '/projects/demo', { token: 'x' }],
      ['403 forbidden', 'PUT', '/projects/demo', { token: read }],
      ['403 forbidden_project', 'GET', '/projects/demo', { token: other }],
      ['403 forbidden_project', 'GET', '/projects', { token: other }],
      ['400 invalid_request', 'GET', '/projects/Bad!'],
      ['404 not_found', 'GET', '/projects/none'],
      ['404 not_found', 'GET', '/projects/demo/nope/nope'],
      ['400 confirm_mismatch', 'DELETE', '/projects/demo', { json: { confirm: 'x' } }],
      ['415 unsupported_media', 'PUT', '/projects/demo/sources/logo', { bytes: new Uint8Array([1, 2]) }],
      ['413 payload_too_large', 'PUT', '/projects/demo/sources/logo', { bytes: big }],
      ['428 precondition_required', 'PUT', '/projects/demo/config', { json: CONFIG }],
      ['412 version_conflict', 'PUT', '/projects/demo/config', { json: CONFIG, headers: match('"v1"') }],
      ['422 invalid_config', 'PUT', '/projects/demo/config', { json: { locales: [] }, headers: match('"v2"') }],
      ['412 version_conflict', 'PUT', '/projects/demo/templates/hero', { json: TEMPLATE, headers: { 'If-None-Match': '*' } }],
      ['422 invalid_template', 'PUT', '/projects/demo/templates/x', { json: {}, headers: { 'If-None-Match': '*' } }],
      ['409 template_in_use', 'DELETE', '/projects/demo/templates/hero', { headers: match('"v1"') }],
      ['409 preset_in_use', 'DELETE', '/presets/custom/card', { headers: match('"v1"') }],
      ['412 version_conflict', 'DELETE', '/presets/custom/card', { headers: match('"v9"') }],
      ['422 invalid_preset', 'PUT', '/presets/custom/card', { json: {}, headers: match('"v1"') }],
      ['405 method_not_allowed', 'PUT', '/presets/favicon'],
      ['403 forbidden', 'PUT', '/fonts/Inter', { token: push }],
      ['400 invalid_request', 'GET', '/projects/demo/jobs?wait=61'],
      ['422 invalid_combo', 'POST', '/projects/demo/render', { json: { ...render, profile: 'nope' } }],
      ['422 invalid_sources', 'POST', '/projects/demo/render', { json: { ...render, sources: { 'a b': 'c' } } }],
    ]
    for (const [expected, method, path, init] of cases) {
      const [now, old] = await Promise.all(both(path).map((p) => env.call(method, p, init)))
      const label = `${method} ${path} → ${expected}`
      const { error, ...extra } = (await old!.json()) as Json
      expect(`${old!.status} ${error.code}`, label).toBe(expected)
      expect(now!.status, label).toBe(old!.status)
      expect(now!.headers.get('content-type'), label).toBe('application/problem+json')
      expect(now!.headers.get('etag'), label).toBe(old!.headers.get('etag'))
      expect(now!.headers.get('allow'), label).toBe(old!.headers.get('allow'))
      const body = (await now!.json()) as Json
      // 없는 경로의 문구에는 부른 주소가 들어 있다.
      const message = error.message.replace(' /api/v1/', ' /api/v1/orgs/default/')
      const { type, title, requestId, ...rest } = body
      expect(type).toBe('about:blank')
      expect(title, label).toMatch(/^[A-Z][a-z ]+$/)
      expect(requestId, label).toBe(now!.headers.get('x-request-id'))
      expect(rest, label).toEqual({
        ...extra,
        status: old!.status,
        code: CODES[error.code] ?? error.code,
        userMessage: message,
        ...(error.issues ? { issues: error.issues } : {}),
      })
    }
  })

  it('a preset that breaks a config names the projects, and a crash says nothing about its cause', async () => {
    const env = await seeded()
    const devices = { phone: { title: 'P', width: 10, height: 10 }, tablet: { title: 'T', width: 20, height: 20 } }
    await env.ok('PUT', '/presets/custom/dev', { json: { ...PRESET, devices }, headers: { 'If-None-Match': '*' } })
    const profiles = { ...CONFIG.profiles, d: { preset: 'custom/dev', devices: ['phone', 'tablet'], vars: { title: 'D' } } }
    await env.ok('PUT', '/projects/demo/config', { json: { ...CONFIG, profiles }, headers: { 'If-Match': '"v2"' } })
    const json = { ...PRESET, devices: { phone: devices.phone } }
    const answers: Json[] = []
    for (const path of both('/presets/custom/dev')) {
      const res = await env.call('PUT', path, { json, headers: { 'If-Match': '"v1"' } })
      expect(res.status).toBe(422)
      answers.push((await res.json()) as Json)
    }
    expect(answers[0]).toMatchObject({ code: 'preset_breaks_config', projects: [{ project: 'demo', issues: expect.any(Array) }] })
    expect(answers[1]).toMatchObject({ error: { code: 'preset_breaks_config' }, projects: answers[0]!.projects })

    await rows(env.db, 'DROP TABLE outputs')
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await env.call('GET', both('/projects/demo/outputs')[0])
    expect(res.status).toBe(500)
    const body = (await res.json()) as Json
    expect(body).toMatchObject({ code: 'internal_error', requestId: res.headers.get('x-request-id') })
    expect(JSON.stringify(body)).not.toContain('outputs')
    expect(String(log.mock.calls[0]![0])).toContain(body.requestId)
    log.mockRestore()
  })

  it('writes work at the new address', async () => {
    const env = await seeded()
    const [base] = both('/projects/fresh')
    expect(await (await env.call('PUT', base)).json()).toEqual({ slug: 'fresh' })
    expect((await env.call('PUT', `${base}/sources/logo`, { bytes: PNG })).status).toBe(201)
    const saved = await env.call('PUT', `${base}/config`, { json: { locales: ['en'], profiles: {} }, headers: { 'If-Match': '"v1"' } })
    expect([saved.status, saved.headers.get('etag')]).toEqual([200, '"v2"'])
    const image = await env.call('POST', both('/projects/demo/render')[0], { json: { template: TEMPLATE, profile: 'card' } })
    expect([image.status, image.headers.get('content-type')]).toEqual([200, 'image/png'])
    expect((await env.call('DELETE', base, { json: { confirm: 'fresh' } })).status).toBe(204)
  })
})
