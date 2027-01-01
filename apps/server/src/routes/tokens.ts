import { randomBytes, randomUUID } from 'node:crypto'
import { PROJECT_PATTERN } from '@mintage/core'
import type { TokenInfo } from '@mintage/core'
import { Hono } from 'hono'
import { z } from 'zod'
import { refuseIssuedToken, requireScope, sha256Token, type AppEnv } from '../auth.ts'
import { apiError } from '../http/shape.ts'
import { PREVIOUS_ADMIN_TOKEN_ID } from '../repo/previous-admin-token.ts'
import * as projects from '../repo/projects.ts'
import { listActive, put, revoke, type TokenRow } from '../repo/tokens.ts'

const Body = z.object({
  // PostgreSQL 의 글자에는 NUL 이 들어가지 않는다.
  name: z
    .string()
    .min(1)
    .max(100)
    .refine((s) => !s.includes('\0')),
  scope: z.enum(['read', 'push', 'admin']),
  project: z.string().regex(PROJECT_PATTERN).optional(),
})

const info = (t: TokenRow): TokenInfo => ({
  id: t.id,
  name: t.name,
  scope: t.scope,
  project: t.project,
  createdAt: t.createdAt,
  lastUsedAt: t.lastUsedAt,
  expiresAt: null,
})

export function tokenRoutes(): Hono<AppEnv> {
  const app = new Hono<AppEnv>()
  app.get('/', requireScope('admin', 'global-write'), async (c) => {
    const previous = await c.get('deps').previousAdminToken.get()
    const issued = (await c.get('org').run(listActive)).map(info)
    if (!previous) return c.json(issued)
    const first: TokenInfo = { id: PREVIOUS_ADMIN_TOKEN_ID, name: '이전 관리자 토큰', scope: 'admin', project: null, ...previous }
    return c.json([first, ...issued])
  })
  app.post('/', requireScope('admin', 'global-write'), refuseIssuedToken, async (c) => {
    const parsed = Body.safeParse(await c.req.json().catch(() => undefined))
    if (!parsed.success) {
      return apiError(c, 400, 'invalid_request', 'name(문자열)과 scope(read|push|admin), 선택으로 project(프로젝트 slug)가 필요합니다')
    }
    const { run } = c.get('org')
    const project = parsed.data.project ?? null
    // 관리자만 쓰는 라우트는 모두 모든 프로젝트의 것이라, 한 프로젝트의 관리자 토큰으로는 아무것도 더 할 수 없다.
    if (parsed.data.scope === 'admin' && project !== null) {
      return apiError(c, 400, 'invalid_request', '관리자 토큰은 프로젝트를 지정할 수 없습니다')
    }
    if (project !== null && !(await run((t) => projects.exists(t, project))))
      return apiError(c, 404, 'not_found', `프로젝트가 없습니다: ${project}`)
    const token = `ms_${randomBytes(32).toString('base64url')}`
    const { name, scope } = parsed.data
    const row = await run((t) => put(t, { id: randomUUID(), name, scope, project, hash: sha256Token(token) }))
    return c.json({ id: row.id, name: row.name, scope: row.scope, project, token }, 201)
  })
  app.delete('/:id', requireScope('admin', 'global-write'), refuseIssuedToken, async (c) => {
    const id = c.req.param('id')
    const { previousAdminToken } = c.get('deps')
    const revoked = id === PREVIOUS_ADMIN_TOKEN_ID ? await previousAdminToken.revoke() : await c.get('org').run((t) => revoke(t, id))
    if (!revoked) return apiError(c, 404, 'not_found', '토큰이 없습니다')
    return c.body(null, 204)
  })
  return app
}
