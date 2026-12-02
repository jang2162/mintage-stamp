import { randomBytes, randomUUID } from 'node:crypto'
import { Hono } from 'hono'
import { z } from 'zod'
import { apiError, requireScope, sha256Token, type AppEnv } from '../auth.ts'
import { put, revoke } from '../repo/tokens.ts'

const Body = z.object({ name: z.string().min(1).max(100), scope: z.enum(['read', 'push']) })

export function tokenRoutes(): Hono<AppEnv> {
  const app = new Hono<AppEnv>()
  app.post('/api/v1/tokens', requireScope('admin'), async (c) => {
    const parsed = Body.safeParse(await c.req.json().catch(() => undefined))
    if (!parsed.success) return apiError(c, 400, 'invalid_request', 'name(문자열)과 scope(read|push)가 필요하다')
    const token = `ms_${randomBytes(32).toString('base64url')}`
    const id = randomUUID()
    put(c.get('deps').db, { id, name: parsed.data.name, scope: parsed.data.scope, hash: sha256Token(token) })
    return c.json({ id, name: parsed.data.name, scope: parsed.data.scope, token }, 201)
  })
  app.delete('/api/v1/tokens/:id', requireScope('admin'), (c) => {
    if (!revoke(c.get('deps').db, c.req.param('id'))) return apiError(c, 404, 'not_found', '토큰이 없다')
    return c.body(null, 204)
  })
  return app
}
