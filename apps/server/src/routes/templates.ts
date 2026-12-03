import { builtinTemplates, canonicalJson, parseTemplate, SLOT_PATTERN, TemplateError } from '@mintage/core'
import type { TemplateDoc, TemplateInfo } from '@mintage/core'
import { Hono } from 'hono'
import { apiError, requireScope, type AppEnv } from '../auth.ts'
import type { Db } from '../db.ts'
import { loadProjectTemplates } from '../reconcile.ts'
import * as configs from '../repo/configs.ts'
import { presetRegistry } from '../repo/presets.ts'
import * as templates from '../repo/templates.ts'
import { bodyJson, existingProject, uploadLimit, writeAndReconcile, writeDeps } from './common.ts'

const BUILTIN = 'builtin/'

/**
 * 템플릿 id(builtin/<name>·project/<name>) → 현재 설정 판에서 그것을 쓰는 프로필.
 * 템플릿을 적지 않은 프로필은 프리셋의 기본 템플릿을 쓴다(전개와 같은 규칙).
 * 저장된 설정은 검증을 지났지만, 모양이 어긋난 판 때문에 목록이 실패하지 않게 preset·template 만 본다.
 */
function usersByTemplate(db: Db, project: string): Map<string, string[]> {
  const users = new Map<string, string[]>()
  const stored = configs.current(db, project)
  if (!stored) return users
  const registry = presetRegistry(db)
  const profiles = (JSON.parse(stored.json) as { profiles?: Record<string, { preset?: unknown; template?: unknown }> }).profiles ?? {}
  for (const [profile, p] of Object.entries(profiles)) {
    const fallback = typeof p?.preset === 'string' ? registry.get(p.preset)?.defaultTemplate : undefined
    const id = typeof p?.template === 'string' ? p.template : fallback
    if (id === undefined) continue
    users.set(id, [...(users.get(id) ?? []), profile])
  }
  return users
}

/** 크기를 적지 않은 템플릿(출력 크기를 따름)과 읽지 못한 템플릿은 [0, 0]. */
const sizeOf = (doc: TemplateDoc | undefined): [number, number] => doc?.size ?? [0, 0]

export function templateRoutes(): Hono<AppEnv> {
  const app = new Hono<AppEnv>()

  // 내장(이름순) 다음 프로젝트 템플릿(이름순).
  app.get('/api/v1/projects/:p/templates', requireScope('read', 'project'), existingProject, (c) => {
    const project = c.req.param('p')
    const { db, blobs } = writeDeps(c)
    const users = usersByTemplate(db, project)
    const loaded = loadProjectTemplates(db, blobs, project).templates
    const builtin: TemplateInfo[] = Object.keys(builtinTemplates)
      .filter((id) => id.startsWith(BUILTIN))
      .sort()
      .map((id) => ({
        name: id.slice(BUILTIN.length),
        builtin: true,
        size: sizeOf(builtinTemplates[id]),
        updatedAt: null,
        usedBy: users.get(id) ?? [],
      }))
    const own: TemplateInfo[] = templates.list(db, project).map((t) => ({
      name: t.name,
      builtin: false,
      size: sizeOf(loaded[`project/${t.name}`]),
      updatedAt: t.updatedAt,
      usedBy: users.get(`project/${t.name}`) ?? [],
    }))
    return c.json([...builtin, ...own])
  })

  // 올린 그대로(정규화한 JSON)의 바이트를 낸다.
  app.get('/api/v1/projects/:p/templates/:name', requireScope('read', 'project'), existingProject, (c) => {
    const project = c.req.param('p')
    const name = c.req.param('name')
    const { db, blobs } = writeDeps(c)
    const row = SLOT_PATTERN.test(name) ? templates.get(db, project, name) : undefined
    if (!row || !blobs.has(row.hash)) return apiError(c, 404, 'not_found', `템플릿이 없다: project/${name}`)
    return c.body(blobs.get(row.hash) as Uint8Array<ArrayBuffer>, 200, { 'content-type': 'application/json; charset=utf-8' })
  })

  app.get('/api/v1/templates/builtin/:name', requireScope('read', 'global-read'), (c) => {
    const id = `${BUILTIN}${c.req.param('name')}`
    if (!Object.hasOwn(builtinTemplates, id)) return apiError(c, 404, 'not_found', `내장 템플릿이 없다: ${id}`)
    return c.json(builtinTemplates[id])
  })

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
