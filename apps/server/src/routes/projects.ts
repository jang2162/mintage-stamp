import { PROJECT_PATTERN } from '@mintage/core'
import { Hono } from 'hono'
import { apiError, requireScope, type AppEnv } from '../auth.ts'
import * as projects from '../repo/projects.ts'

export function projectRoutes(): Hono<AppEnv> {
  const app = new Hono<AppEnv>()
  // 이미 있으면 그대로 둔다.
  app.put('/api/v1/projects/:p', requireScope('push'), (c) => {
    const slug = c.req.param('p')
    if (!PROJECT_PATTERN.test(slug)) return apiError(c, 400, 'invalid_request', `프로젝트 slug 가 올바르지 않다: ${slug}`)
    projects.ensure(c.get('deps').db, slug)
    return c.json({ slug })
  })
  return app
}
