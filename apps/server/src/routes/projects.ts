import { PROJECT_PATTERN } from '@mintage/core'
import type { ProjectConfig } from '@mintage/core'
import { Hono } from 'hono'
import { apiError, requireScope, type AppEnv } from '../auth.ts'
import { writeProject } from '../reconcile.ts'
import * as configs from '../repo/configs.ts'
import { lockOrg } from '../repo/locks.ts'
import * as projects from '../repo/projects.ts'
import { bodyJson, existingProject, projectNotFound } from './common.ts'

/** 새 프로젝트의 설정 판 1. */
const DEFAULT_CONFIG: ProjectConfig = { locales: ['en'], defaultLocale: 'en', profiles: {} }

export function projectRoutes(): Hono<AppEnv> {
  const app = new Hono<AppEnv>()

  app.get('/api/v1/projects', requireScope('read', 'global-write'), async (c) => c.json(await c.get('org').run(projects.summaries)))

  app.get('/api/v1/projects/:p', requireScope('read', 'project'), existingProject, async (c) => {
    const detail = await c.get('org').run((t) => projects.detail(t, c.req.param('p')))
    if (!detail) return projectNotFound(c, c.req.param('p'))
    return c.json(detail)
  })

  // 이미 있으면 그대로 둔다. 새로 만들 때는 설정 판 1 을 같은 트랜잭션에서 만든다.
  app.put('/api/v1/projects/:p', requireScope('push', 'global-write'), async (c) => {
    const slug = c.req.param('p')
    if (!PROJECT_PATTERN.test(slug)) return apiError(c, 400, 'invalid_request', `프로젝트 slug 가 올바르지 않다: ${slug}`)
    await c.get('org').run(async (t) => {
      await lockOrg(t, 'shared')
      if (await projects.ensure(t, slug)) await configs.insert(t, slug, JSON.stringify(DEFAULT_CONFIG), c.get('tokenId'))
    })
    return c.json({ slug })
  })

  // 잘못 지우지 않게 본문 { confirm } 이 프로젝트 이름과 같아야 한다.
  // 대기 작업은 행째 지워지고, 실행 중이던 작업은 워커가 산출물이 사라진 것을 보고 결과를 버린다.
  app.delete('/api/v1/projects/:p', requireScope('admin', 'global-write'), existingProject, async (c) => {
    const slug = c.req.param('p')
    const body = await bodyJson(c)
    const confirm = typeof body === 'object' && body !== null ? (body as { confirm?: unknown }).confirm : undefined
    if (confirm !== slug) return apiError(c, 400, 'confirm_mismatch', `본문 { "confirm": "${slug}" } 이 프로젝트 이름과 같아야 한다`)
    await writeProject(c.get('org'), slug, (t) => projects.remove(t, slug))
    return c.body(null, 204)
  })

  return app
}
