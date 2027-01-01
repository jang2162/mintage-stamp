import { Hono } from 'hono'
import { describe, expect, it, vi } from 'vitest'
import type { AppEnv } from '../src/auth.ts'
import { legacyResource } from '../src/http/org.ts'
import { projectRoutes } from '../src/routes/projects.ts'
import { NEW, oldRoutes, routesOf, seeded } from './seeded.ts'

const ORG_B = '00000000-0000-7000-8000-00000000000b'

const withoutId = async (res: Response) => {
  const { requestId, ...body } = (await res.json()) as Record<string, unknown>
  expect(requestId).toBe(res.headers.get('x-request-id'))
  return body
}

type Env = Awaited<ReturnType<typeof seeded>>
type App = Env['app']

/** 새 주소의 라우트를 하나씩 불러 조직 확인을 빠뜨린 것을 찾는다. */
async function unguarded(env: Env, app: App): Promise<string[]> {
  const missing = await withoutId(await env.call('GET', '/api/v1/orgs/default/projects/none'))
  const found: string[] = []
  const routes = routesOf(app, NEW)
  if (routes.length === 0) throw new Error('라우트를 하나도 찾지 못했다')
  for (const route of routes) {
    const [method, path] = route.split(' ') as [string, string]
    // 기본 조직에 실제로 있는 것을 다른 조직의 주소로 부른다.
    const other = await env.call(method, env.fill(path, 'other'), {}, app)
    const anonymous = await env.call(method, env.fill(path, 'other'), { token: null }, app)
    const wrong = await env.call(method, env.fill(path), { token: 'nope' }, app)
    const body = other.status === 404 ? await withoutId(other) : undefined
    const guarded =
      body?.code === missing.code &&
      body?.title === missing.title &&
      JSON.stringify(Object.keys(body ?? {})) === JSON.stringify(Object.keys(missing)) &&
      anonymous.status === 401 &&
      wrong.status === 401
    if (!guarded) found.push(route)
  }
  return found
}

describe('organization check', () => {
  it('every new route needs a login and an organization the caller can see', async () => {
    const env = await seeded()
    const routes = routesOf(env.app, NEW)
    expect(routes).toHaveLength(39)
    expect(await unguarded(env, env.app)).toEqual([])
    // 위의 부름이 하나도 바꾸지 않았고, 같은 것이 기본 조직의 주소에서는 있다.
    for (const route of routes.filter((r) => r.startsWith('GET '))) {
      const res = await env.call('GET', env.fill(route.slice(4)))
      expect(res.status, route).toBe(200)
    }
  })

  it('all other organizations look the same', async () => {
    const env = await seeded()
    const bodies = new Set<string>()
    for (const slug of ['other', 'Default', 'default2', '%64efault2', '00000000-0000-7000-8000-000000000001']) {
      const res = await env.call('GET', `/api/v1/orgs/${slug}/projects`)
      expect(res.status, slug).toBe(404)
      expect(res.headers.get('content-type')).toBe('application/problem+json')
      bodies.add(JSON.stringify(await withoutId(res)))
    }
    expect(bodies.size).toBe(1)
  })

  it('new and old routes come in pairs', async () => {
    const { app } = await seeded()
    const strip = (routes: string[], prefix: string) => routes.map((r) => r.replace(prefix, '/')).sort()
    expect(strip(oldRoutes(app), '/api/v1/')).toEqual(strip(routesOf(app, NEW), NEW))
  })

  it('the check above notices a route that skipped the middleware', async () => {
    const env = await seeded()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const broken = (sub: Hono<AppEnv>): App => {
      const app = new Hono<AppEnv>()
      // 앞의 것은 정상 앱의 공통 미들웨어를 그대로 쓴다.
      app.use('*', async (c, next) => {
        c.set('requestId', 'x'.repeat(8))
        await next()
        c.res.headers.set('x-request-id', 'x'.repeat(8))
      })
      app.use('*', async (c, next) => {
        const nothing = { find: async () => undefined }
        c.set('deps', {
          config: env.deps.config,
          queue: env.queue,
          tokens: nothing,
          previousAdminToken: { use: async () => 'ok' },
        } as never)
        await next()
      })
      app.route('/api/v1/orgs/:orgSlug/projects', sub)
      app.onError((_, c) => c.json({}, 500))
      return app
    }
    // 미들웨어 없이 붙인 것은 닫힌 채 실패하고(500), 옛 주소의 것으로 잘못 붙인 것은 열린다. 둘 다 잡아야 한다.
    const bare = broken(projectRoutes())
    expect((await env.call('GET', '/api/v1/orgs/other/projects', {}, bare)).status).toBe(500)
    expect(await unguarded(env, bare)).toHaveLength(4)
    const orgOf = (id: string) => ({ ...env.db.tenant(id), blobs: env.blobs.forOrg(id) })
    const opened = broken(legacyResource({ orgOf, resolveOrg: () => undefined }, [projectRoutes]))
    expect((await env.call('GET', '/api/v1/orgs/other/projects', {}, opened)).status).toBe(200)
    expect((await unguarded(env, opened)).length).toBeGreaterThan(0)
    vi.restoreAllMocks()
  })

  it('another organization the caller can see has none of this one', async () => {
    const resolveOrg = (slug: string) => ({ default: '00000000-0000-7000-8000-000000000001', b: ORG_B })[slug]
    const env = await seeded({ resolveOrg })
    const at = (path: string) => `/api/v1/orgs/b${path}`
    for (const path of ['/projects', '/projects/demo', '/fonts', '/presets', `/blobs/${env.asset.hash}`, `/fonts/${env.font.hash}/file`]) {
      const res = await env.call('GET', at(path))
      const text = await res.text()
      // 404 의 문구에는 부른 이름이 그대로 들어 있다.
      if (res.status === 200) expect(text, path).not.toMatch(/demo|custom\/card|"Inter"/)
      if (/demo|blobs|file/.test(path)) expect(res.status, path).toBe(404)
      else expect(res.status, path).toBe(200)
    }
    expect((await env.call('GET', at('/presets/custom/card'))).status).toBe(404)
    // 같은 이름으로 만들어도 기본 조직의 것은 그대로다.
    expect((await env.call('PUT', at('/projects/demo'))).status).toBe(200)
    expect((await env.call('DELETE', at('/projects/demo'), { json: { confirm: 'demo' } })).status).toBe(204)
    expect(await env.ok('GET', '/projects/demo/sources')).toHaveLength(1)
  })
})
