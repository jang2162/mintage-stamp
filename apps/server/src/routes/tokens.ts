import { randomBytes, randomUUID } from 'node:crypto'
import { PROJECT_PATTERN } from '@mintage/core'
import type { TokenInfo } from '@mintage/core'
import { Hono } from 'hono'
import { z } from 'zod'
import { apiError, requireScope, sha256Token, type AppEnv } from '../auth.ts'
import * as projects from '../repo/projects.ts'
import { listActive, put, revoke, type TokenRow } from '../repo/tokens.ts'

const Body = z.object({
  // PostgreSQL 의 글자에는 NUL 이 들어가지 않는다.
  name: z
    .string()
    .min(1)
    .max(100)
    .refine((s) => !s.includes('\0')),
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
  app.get('/api/v1/tokens', requireScope('admin', 'global-write'), async (c) => c.json((await c.get('org').run(listActive)).map(info)))
  app.post('/api/v1/tokens', requireScope('admin', 'global-write'), async (c) => {
    const parsed = Body.safeParse(await c.req.json().catch(() => undefined))
    if (!parsed.success) {
      return apiError(c, 400, 'invalid_request', 'name(문자열)과 scope(read|push), 선택으로 project(프로젝트 slug)가 필요하다')
    }
    const { run } = c.get('org')
    const project = parsed.data.project ?? null
    if (project !== null && !(await run((t) => projects.exists(t, project))))
      return apiError(c, 404, 'not_found', `프로젝트가 없다: ${project}`)
    const token = `ms_${randomBytes(32).toString('base64url')}`
    const { name, scope } = parsed.data
    const row = await run((t) => put(t, { id: randomUUID(), name, scope, project, hash: sha256Token(token) }))
    return c.json({ id: row.id, name: row.name, scope: row.scope, project, token }, 201)
  })
  app.delete('/api/v1/tokens/:id', requireScope('admin', 'global-write'), async (c) => {
    if (!(await c.get('org').run((t) => revoke(t, c.req.param('id'))))) return apiError(c, 404, 'not_found', '토큰이 없다')
    return c.body(null, 204)
  })
  return app
}
