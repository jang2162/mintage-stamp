import { canonicalJson, parseTemplate, SLOT_PATTERN, TemplateError } from '@mintage/core'
import { Hono } from 'hono'
import { apiError, requireScope, type AppEnv } from '../auth.ts'
import * as templates from '../repo/templates.ts'
import { bodyJson, existingProject, uploadLimit, writeAndReconcile, writeDeps } from './common.ts'

export function templateRoutes(): Hono<AppEnv> {
  const app = new Hono<AppEnv>()
  // 프로젝트 설정은 이 템플릿을 project/<name> 으로 가리킨다.
  app.put('/api/v1/projects/:p/templates/:name', requireScope('push', 'project'), existingProject, uploadLimit, async (c) => {
    const project = c.req.param('p')
    const name = c.req.param('name')
    if (!SLOT_PATTERN.test(name)) return apiError(c, 400, 'invalid_request', `템플릿 이름이 올바르지 않다: ${name}`)
    const json = await bodyJson(c)
    if (json === undefined) {
      return apiError(c, 422, 'invalid_template', '본문이 JSON 이 아니다', [{ path: '', message: 'JSON 을 읽을 수 없습니다' }])
    }
    try {
      parseTemplate(json)
    } catch (e) {
      if (e instanceof TemplateError) return apiError(c, 422, 'invalid_template', '템플릿이 올바르지 않다', e.issues)
      throw e
    }
    const { db, blobs } = writeDeps(c)
    const hash = blobs.put(new TextEncoder().encode(canonicalJson(json)))
    const { changed } = await writeAndReconcile(c, project, () => {
      if (templates.get(db, project, name)?.hash === hash) return { value: undefined, changed: false }
      templates.put(db, project, name, hash)
      return { value: undefined, changed: true }
    })
    return c.json({ id: `project/${name}`, name, hash, created: changed })
  })
  return app
}
