import { randomBytes, randomUUID } from 'node:crypto'
import { PROJECT_PATTERN } from '@mintage/core'
import type { TokenInfo } from '@mintage/core'
import { Hono } from 'hono'
import { z } from 'zod'
import { apiError, requireScope, sha256Token, type AppEnv } from '../auth.ts'
import * as projects from '../repo/projects.ts'
import { listActive, put, revoke, type TokenRow } from '../repo/tokens.ts'

const Body = z.object({
  name: z.string().min(1).max(100),
  scope: z.enum(['read', 'push']),
  project: z.string().regex(PROJECT_PATTERN).optional(),
})

const info = (t: TokenRow): TokenInfo => ({
  id: t.id,
  name: t.name,
  scope: t.scope,
  project: t.project,
  createdAt: t.createdAt,
  lastUsedAt: t.lastUsedAt,
})

export function tokenRoutes(): Hono<AppEnv> {
  const app = new Hono<AppEnv>()
  app.get('/api/v1/tokens', requireScope('admin', 'global-write'), (c) => c.json(listActive(c.get('deps').db).map(info)))
  app.post('/api/v1/tokens', requireScope('admin', 'global-write'), async (c) => {
    const parsed = Body.safeParse(await c.req.json().catch(() => undefined))
    if (!parsed.success) {
      return apiError(c, 400, 'invalid_request', 'name(문자열)과 scope(read|push), 선택으로 project(프로젝트 slug)가 필요하다')
    }
    const { db } = c.get('deps')
    const project = parsed.data.project ?? null
    if (project !== null && !projects.exists(db, project)) return apiError(c, 404, 'not_found', `프로젝트가 없다: ${project}`)
    const token = `ms_${randomBytes(32).toString('base64url')}`
    const row = put(db, { id: randomUUID(), name: parsed.data.name, scope: parsed.data.scope, project, hash: sha256Token(token) })
    return c.json({ id: row.id, name: row.name, scope: row.scope, project, token }, 201)
  })
  app.delete('/api/v1/tokens/:id', requireScope('admin', 'global-write'), (c) => {
    if (!revoke(c.get('deps').db, c.req.param('id'))) return apiError(c, 404, 'not_found', '토큰이 없다')
    return c.body(null, 204)
  })
  return app
}
