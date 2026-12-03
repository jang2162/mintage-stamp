import { PROJECT_PATTERN } from '@mintage/core'
import type { ProjectConfig } from '@mintage/core'
import { Hono } from 'hono'
import { apiError, requireScope, type AppEnv } from '../auth.ts'
import { inTransaction } from '../reconcile.ts'
import * as configs from '../repo/configs.ts'
import * as projects from '../repo/projects.ts'

/** 새 프로젝트의 설정 판 1. */
const DEFAULT_CONFIG: ProjectConfig = { locales: ['en'], defaultLocale: 'en', profiles: {} }

export function projectRoutes(): Hono<AppEnv> {
  const app = new Hono<AppEnv>()
  // 이미 있으면 그대로 둔다. 새로 만들 때는 설정 판 1 을 같은 트랜잭션에서 만든다.
  app.put('/api/v1/projects/:p', requireScope('push', 'global-write'), (c) => {
    const slug = c.req.param('p')
    if (!PROJECT_PATTERN.test(slug)) return apiError(c, 400, 'invalid_request', `프로젝트 slug 가 올바르지 않다: ${slug}`)
    const { db } = c.get('deps')
    inTransaction(db, () => {
      if (projects.exists(db, slug)) return
      projects.ensure(db, slug)
      configs.insert(db, slug, JSON.stringify(DEFAULT_CONFIG), c.get('tokenId'))
    })
    return c.json({ slug })
  })
  return app
}
