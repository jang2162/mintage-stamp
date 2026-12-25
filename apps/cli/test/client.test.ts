import { createServer } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { API_LEVEL } from '@mintage/core/light'
import { ApiClient } from '../src/client.ts'
import { CliError } from '../src/errors.ts'
import { startTestServer, type TestServer } from './helpers/server.ts'

let server: TestServer

beforeAll(async () => {
  server = await startTestServer({ worker: false })
})

afterAll(async () => {
  await server?.stop()
})

async function rejection(p: Promise<unknown>): Promise<CliError> {
  try {
    await p
  } catch (e) {
    if (e instanceof CliError) return e
    throw e
  }
  throw new Error('did not reject')
}

async function closedPort(): Promise<number> {
  const s = createServer()
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r))
  const port = (s.address() as { port: number }).port
  await new Promise<void>((r) => s.close(() => r()))
  return port
}

describe('ApiClient', () => {
  it('checks the API level and reads with a valid token', async () => {
    const client = new ApiClient(server.url, server.pushToken)
    expect((await client.checkApi()).api).toBe(API_LEVEL)
    expect((await client.getList('/api/v1/orgs/default/presets')).length).toBeGreaterThan(5)
  })

  it('puts JSON and bytes', async () => {
    const client = new ApiClient(server.url, server.pushToken)
    await client.putJson('/api/v1/orgs/default/projects/cli-test', {})
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>')
    const info = await client.putBytes<{ hash: string }>('/api/v1/orgs/default/projects/cli-test/sources/logo', svg, 'image/svg+xml')
    expect(info.hash).toMatch(/^[0-9a-f]{64}$/)
  })

  describe('friendly errors', () => {
    it('closed port exits 1 with cannot reach', async () => {
      const url = `http://127.0.0.1:${await closedPort()}`
      const e = await rejection(new ApiClient(url, null).checkApi())
      expect(e.code).toBe(1)
      expect(e.message).toContain(`cannot reach ${url}`)
    })

    it('a 200 that is not JSON points at the address', async () => {
      const html: typeof fetch = async () => new Response('<!doctype html><title>hi</title>', { headers: { 'content-type': 'text/html' } })
      const client = new ApiClient('https://wrong.example.com', 'ms_secret', html)
      const calls = [
        () => client.checkApi(),
        () => client.getJson('/api/v1/orgs/default/presets'),
        () => client.getJsonOrNull('/api/v1/orgs/default/presets/x'),
        () => client.putJson('/api/v1/orgs/default/projects/p', {}),
        () => client.putBytes('/api/v1/orgs/default/projects/p/sources/logo', new Uint8Array([1]), 'image/png'),
      ]
      for (const call of calls) {
        const e = await rejection(call())
        expect(e.code).toBe(1)
        expect(e.message).toContain('https://wrong.example.com')
        expect(e.message).toContain('not JSON')
        expect(e.hint).toContain('mintage-stamp server')
        expect(e.message + e.hint).not.toContain('ms_secret')
      }
    })

    it('wrong token exits 2 with a login hint', async () => {
      const e = await rejection(new ApiClient(server.url, 'ms_wrong').getJson('/api/v1/orgs/default/presets'))
      expect(e.code).toBe(2)
      expect(e.message).toContain('unauthorized')
      expect(e.hint).toContain('mintage login')
    })

    it('a read token cannot push — 403 exits 2', async () => {
      const issued = await fetch(new URL('/api/v1/tokens', server.url), {
        method: 'POST',
        headers: { Authorization: `Bearer ${server.adminToken}`, 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'r', scope: 'read' }),
      })
      const { token } = (await issued.json()) as { token: string }
      const e = await rejection(new ApiClient(server.url, token).putJson('/api/v1/orgs/default/projects/nope', {}))
      expect(e.code).toBe(2)
    })

    it('422 exits 2 with issue lines', async () => {
      const client = new ApiClient(server.url, server.pushToken)
      await client.putJson('/api/v1/orgs/default/projects/cli-test', {})
      const res = await client.call('PUT', '/api/v1/orgs/default/projects/cli-test/config', {
        json: { nope: true },
        headers: { 'If-Match': '"v1"' },
      })
      expect(res.status).toBe(422)
      const e = client.failure('PUT', '/api/v1/orgs/default/projects/cli-test/config', res)
      expect(e.code).toBe(2)
      expect(
        e.message
          .split('\n')
          .slice(1)
          .some((l) => /^ {2}\S*: .+/.test(l)),
      ).toBe(true)
    })

    it('missing resource (404) exits 1', async () => {
      const e = await rejection(new ApiClient(server.url, server.pushToken).getJson('/api/v1/orgs/default/nowhere'))
      expect(e.code).toBe(1)
    })

    it('health with api 2 exits 2 and says which side to upgrade', async () => {
      const fake = (async () => Response.json({ ok: true, version: '9.0.0', api: API_LEVEL + 1, core: 'x', renderer: 'x' })) as typeof fetch
      const e = await rejection(new ApiClient('http://fake.invalid', null, fake).checkApi())
      expect(e.code).toBe(2)
      expect(e.hint).toBe('the server is newer; upgrade the mintage-stamp package in this repository')

      const old = (async () => Response.json({ ok: true, version: '0.0.1', api: 0, core: 'x', renderer: 'x' })) as typeof fetch
      const e2 = await rejection(new ApiClient('http://fake.invalid', null, old).checkApi())
      expect(e2.code).toBe(2)
      expect(e2.hint).toContain('server')

      // 0.1.0 은 api 가 같지만 조직 주소가 없다.
      const first = (async () => Response.json({ ok: true, version: '0.1.0', api: API_LEVEL, core: 'x', renderer: 'x' })) as typeof fetch
      const e3 = await rejection(new ApiClient('http://fake.invalid', null, first).checkApi())
      expect(e3).toMatchObject({
        code: 2,
        message: 'server 0.1.0 is too old for this CLI',
        hint: 'the server is older; upgrade the server',
      })
    })

    it('follows nextCursor to the end of a list', async () => {
      const seen: string[] = []
      const paged = (async (url: string) => {
        seen.push(url)
        const next = url.includes('cursor=a%2Fb') ? null : 'a/b'
        return Response.json({ data: next ? [1, 2] : [3], nextCursor: next })
      }) as unknown as typeof fetch
      expect(await new ApiClient('http://fake.invalid', null, paged).getList('/list')).toEqual([1, 2, 3])
      expect(seen).toEqual(['http://fake.invalid/list', 'http://fake.invalid/list?cursor=a%2Fb'])
    })
  })
})
