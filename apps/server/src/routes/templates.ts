import {
  builtinTemplates,
  canonicalJson,
  parseTemplate,
  SLOT_PATTERN,
  TemplateError,
  templateReferences,
  templateUsers,
} from '@mintage/core'
import type { ConfigIssue, ProjectConfig, TemplateDoc, TemplateInfo, TemplateSaveResponse, TemplateUser } from '@mintage/core'
import type { Context } from 'hono'
import { Hono } from 'hono'
import { z } from 'zod'
import { requireScope, type AppEnv } from '../auth.ts'
import { apiError, listJson, pagedJson } from '../http/shape.ts'
import { loadProjectTemplates, writeProject } from '../reconcile.ts'
import * as assets from '../repo/assets.ts'
import * as configs from '../repo/configs.ts'
import { presetRegistry } from '../repo/presets.ts'
import * as templates from '../repo/templates.ts'
import type { OrgTx } from '../tenant.ts'
import { bodyJson, etag, existingProject, projectNotFound, reconcileNow, uploadLimit, VERSION_CURSOR, versionConflict } from './common.ts'

const BUILTIN = 'builtin/'
const PROJECT = 'project/'

const RevertBody = z.object({ version: z.number().int().min(1), ifMatch: z.string().optional() })

/**
 * 템플릿 id(builtin/<name>·project/<name>) → 현재 설정 판에서 그것을 쓰는 프로필·장(core templateUsers).
 * 저장된 설정은 검증을 지났지만, 지금의 core·프리셋으로 모양이 어긋난 판이면 목록이 실패하지 않게 쓰는 곳 없음으로 본다.
 * 목록 표시에만 쓴다. DELETE 는 이것이 아니라 templateReferences 로 판단한다(예외를 삼키지 않는다).
 */
async function usersOf(t: OrgTx, project: string): Promise<(id: string) => TemplateUser[]> {
  const stored = await configs.current(t, project)
  if (!stored) return () => []
  const config = JSON.parse(stored.json) as ProjectConfig
  const registry = await presetRegistry(t)
  return (id) => {
    try {
      return templateUsers(config, registry, id)
    } catch {
      return []
    }
  }
}

/** 크기를 적지 않은 템플릿(출력 크기를 따름)과 읽지 못한 템플릿은 [0, 0]. */
const sizeOf = (doc: TemplateDoc | undefined): [number, number] => doc?.size ?? [0, 0]

/** 그 프로젝트 자산에 없는 asset 을 가리키는 이미지 레이어마다 이슈 하나. */
export async function unknownAssets(t: OrgTx, project: string, doc: TemplateDoc): Promise<ConfigIssue[]> {
  const known = await assets.hashes(t, project)
  const issues: ConfigIssue[] = []
  doc.layers.forEach((l, i) => {
    if (l.type === 'image' && l.asset !== undefined && !known.has(l.asset)) {
      issues.push({ path: `layers.${i}.asset`, message: `이 프로젝트에 없는 파일입니다: ${l.asset}` })
    }
  })
  return issues
}

type Precondition = { ifMatch: string } | { create: true }

type SaveResult =
  | { ok: true; created: boolean; body: TemplateSaveResponse }
  | { ok: false; conflict: number; create: boolean }
  | { ok: false; issues: ConfigIssue[] }

/**
 * 검증 → 판 확인 → 자산 확인 → 새 판 삽입 → 재조정을 한 트랜잭션으로 한다(설정 저장과 같다). 어느 단계든 실패하면 아무것도 바뀌지 않는다.
 * 현재 판과 같은 내용이면 판을 늘리지 않고 현재 판을 돌려준다.
 */
async function save(c: Context<AppEnv>, project: string, name: string, pre: Precondition, json: unknown): Promise<SaveResult | undefined> {
  let doc: TemplateDoc
  try {
    doc = parseTemplate(json)
  } catch (e) {
    if (e instanceof TemplateError) return { ok: false, issues: e.issues }
    throw e
  }
  const org = c.get('org')
  const hash = org.blobs.put(new TextEncoder().encode(canonicalJson(json)))
  const result = await writeProject(org, project, async (t): Promise<SaveResult> => {
    const now = await templates.get(t, project, name)
    const version = now?.version ?? 0
    const matches = 'ifMatch' in pre ? now !== undefined && pre.ifMatch === etag(version) : now === undefined
    if (!matches) return { ok: false, conflict: version, create: 'create' in pre }
    const issues = await unknownAssets(t, project, doc)
    if (issues.length > 0) return { ok: false, issues }
    const saved = now?.hash === hash ? version : await templates.put(t, project, name, hash, c.get('tokenId'))
    const counts = await reconcileNow(c, t, project)
    return { ok: true, created: now === undefined, body: { version: saved, ...counts } }
  })
  if (result?.ok) c.get('deps').queue.kick()
  return result
}

function respond(c: Context<AppEnv>, project: string, name: string, result: SaveResult | undefined) {
  if (!result) return projectNotFound(c, project)
  if (result.ok) return c.json(result.body, result.created ? 201 : 200, { ETag: etag(result.body.version) })
  if ('conflict' in result) {
    const message = result.create
      ? `이미 있는 템플릿입니다: ${PROJECT}${name} (버전 ${result.conflict}). 수정하려면 If-Match: "v<버전>"을 보내세요`
      : result.conflict === 0
        ? `템플릿이 없습니다: ${PROJECT}${name}. 만들려면 If-None-Match: *를 보내세요`
        : `다른 곳에서 템플릿을 변경했습니다(현재 버전 ${result.conflict}). 다시 불러온 뒤 저장하세요`
    return versionConflict(c, result.conflict, message)
  }
  return apiError(c, 422, 'invalid_template', '템플릿이 올바르지 않습니다', result.issues)
}

const badName = (c: Context<AppEnv>, name: string) => apiError(c, 400, 'invalid_request', `템플릿 이름이 올바르지 않습니다: ${name}`)
const notFound = (c: Context<AppEnv>, name: string) => apiError(c, 404, 'not_found', `템플릿이 없습니다: ${PROJECT}${name}`)

/** 저장된 판의 바이트(정규화한 JSON). blob 이 사라졌으면 undefined. */
function templateBytes(c: Context<AppEnv>, hash: string): Uint8Array<ArrayBuffer> | undefined {
  const { blobs } = c.get('org')
  return blobs.has(hash) ? (blobs.get(hash) as Uint8Array<ArrayBuffer>) : undefined
}

const JSON_TYPE = { 'content-type': 'application/json; charset=utf-8' }

export function templateRoutes(): Hono<AppEnv> {
  const app = new Hono<AppEnv>()

  // 내장(이름순) 다음 프로젝트 템플릿(이름순).
  app.get('/:p/templates', requireScope('read', 'project'), existingProject, async (c) => {
    const project = c.req.param('p')
    const { run, blobs } = c.get('org')
    const { users, loaded, rows } = await run(async (t) => ({
      users: await usersOf(t, project),
      loaded: (await loadProjectTemplates(t, blobs, project)).templates,
      rows: await templates.list(t, project),
    }))
    const builtin: TemplateInfo[] = Object.keys(builtinTemplates)
      .filter((id) => id.startsWith(BUILTIN))
      .sort()
      .map((id) => ({
        name: id.slice(BUILTIN.length),
        builtin: true,
        size: sizeOf(builtinTemplates[id]),
        updatedAt: null,
        version: 0,
        usedBy: users(id),
      }))
    const own: TemplateInfo[] = rows.map((t) => ({
      name: t.name,
      builtin: false,
      size: sizeOf(loaded[`${PROJECT}${t.name}`]),
      updatedAt: t.updatedAt,
      version: t.version,
      usedBy: users(`${PROJECT}${t.name}`),
    }))
    return listJson(c, [...builtin, ...own])
  })

  // 현재 판의 올린 그대로(정규화한 JSON) 바이트와 ETag.
  app.get('/:p/templates/:name', requireScope('read', 'project'), existingProject, async (c) => {
    const name = c.req.param('name')
    const row = SLOT_PATTERN.test(name) ? await c.get('org').run((t) => templates.get(t, c.req.param('p'), name)) : undefined
    const bytes = row && templateBytes(c, row.hash)
    if (!row || !bytes) return notFound(c, name)
    return c.body(bytes, 200, { ...JSON_TYPE, ETag: etag(row.version) })
  })

  // 프로젝트 설정은 이 템플릿을 project/<name> 으로 가리킨다. 만들기는 If-None-Match: *, 고치기는 If-Match.
  app.put('/:p/templates/:name', requireScope('push', 'project'), existingProject, uploadLimit, async (c) => {
    const name = c.req.param('name')
    if (!SLOT_PATTERN.test(name)) return badName(c, name)
    const ifMatch = c.req.header('If-Match')
    const create = c.req.header('If-None-Match') === '*'
    if (ifMatch === undefined && !create) {
      return apiError(c, 428, 'precondition_required', '만들 때는 If-None-Match: *, 수정할 때는 If-Match: "v<버전>"이 필요합니다')
    }
    const json = await bodyJson(c)
    if (json === undefined) {
      return apiError(c, 422, 'invalid_template', 'JSON 형식이 올바르지 않습니다', [{ path: '', message: 'JSON을 읽을 수 없습니다' }])
    }
    const pre: Precondition = ifMatch !== undefined ? { ifMatch } : { create: true }
    const project = c.req.param('p')
    return respond(c, project, name, await save(c, project, name, pre, json))
  })

  // 없는 템플릿(지운 것 포함)은 빈 목록이다.
  app.get('/:p/templates/:name/versions', requireScope('read', 'project'), existingProject, async (c) => {
    const name = c.req.param('name')
    if (!SLOT_PATTERN.test(name)) return badName(c, name)
    return pagedJson(c, {
      cursor: VERSION_CURSOR,
      read: (page) => c.get('org').run((t) => templates.versions(t, c.req.param('p'), name, page)),
      cursorOf: (v) => String(v.version),
      item: (v) => v,
    })
  })

  app.get('/:p/templates/:name/versions/:v', requireScope('read', 'project'), existingProject, async (c) => {
    const name = c.req.param('name')
    const v = c.req.param('v')
    if (!SLOT_PATTERN.test(name)) return badName(c, name)
    if (!/^[1-9][0-9]{0,8}$/.test(v)) return apiError(c, 400, 'invalid_request', `버전 번호가 올바르지 않습니다: ${v}`)
    const row = await c.get('org').run((t) => templates.getVersion(t, c.req.param('p'), name, Number(v)))
    const bytes = row && templateBytes(c, row.hash)
    if (!row || !bytes) return apiError(c, 404, 'not_found', `템플릿 버전이 없습니다: ${PROJECT}${name} v${v}`)
    return c.body(bytes, 200, JSON_TYPE)
  })

  // 옛 판의 내용으로 새 판을 만든다. 판 확인·검증·재조정은 PUT 과 같다.
  app.post('/:p/templates/:name/revert', requireScope('push', 'project'), existingProject, async (c) => {
    const project = c.req.param('p')
    const name = c.req.param('name')
    if (!SLOT_PATTERN.test(name)) return badName(c, name)
    const parsed = RevertBody.safeParse(await bodyJson(c))
    if (!parsed.success) return apiError(c, 400, 'invalid_request', '본문은 { version: 버전 번호, ifMatch: "v<버전>" }이어야 합니다')
    const { version, ifMatch } = parsed.data
    if (ifMatch === undefined) return apiError(c, 428, 'precondition_required', 'ifMatch: "v<버전>"이 필요합니다(GET의 ETag)')
    const old = await c.get('org').run((t) => templates.getVersion(t, project, name, version))
    const bytes = old && templateBytes(c, old.hash)
    if (!old || !bytes) return apiError(c, 404, 'not_found', `템플릿 버전이 없습니다: ${PROJECT}${name} v${version}`)
    return respond(c, project, name, await save(c, project, name, { ifMatch }, JSON.parse(new TextDecoder().decode(bytes))))
  })

  // 쓰는 프로필·장이 있으면 409 이고 아무것도 지우지 않는다. 지우면 판 이력도 함께 지운다.
  app.delete('/:p/templates/:name', requireScope('push', 'project'), existingProject, async (c) => {
    const project = c.req.param('p')
    const name = c.req.param('name')
    if (!SLOT_PATTERN.test(name)) return badName(c, name)
    const ifMatch = c.req.header('If-Match')
    if (ifMatch === undefined) return apiError(c, 428, 'precondition_required', 'If-Match: "v<버전>"이 필요합니다(GET의 ETag)')
    const res = await writeProject(c.get('org'), project, async (t) => {
      const now = await templates.get(t, project, name)
      if (!now) return notFound(c, name)
      if (ifMatch !== etag(now.version)) {
        return versionConflict(c, now.version, `다른 곳에서 템플릿을 변경했습니다(현재 버전 ${now.version}). 다시 확인한 뒤 삭제하세요`)
      }
      // 프리셋과 무관하게 글자 그대로의 참조를 센다(설정 검증과 같은 기준). 읽다가 실패하면 삼키지 않는다 — 500 으로 롤백된다.
      const stored = await configs.current(t, project)
      const usedBy = stored ? templateReferences(JSON.parse(stored.json) as ProjectConfig, `${PROJECT}${name}`) : []
      if (usedBy.length > 0) {
        const where = usedBy.map((u) => (u.shots ? `${u.profile}(${u.shots.join(', ')})` : u.profile)).join(', ')
        return apiError(c, 409, 'template_in_use', `사용 중인 템플릿은 삭제할 수 없습니다: ${where}`, undefined, { extra: { usedBy } })
      }
      // 쓰는 곳이 없으니 산출물의 지문은 그대로다 — 재조정하지 않는다.
      await templates.remove(t, project, name)
      return c.body(null, 204)
    })
    return res ?? projectNotFound(c, project)
  })

  return app
}

export function builtinTemplateRoutes(): Hono<AppEnv> {
  const app = new Hono<AppEnv>()
  app.get('/builtin/:name', requireScope('read', 'global-read'), (c) => {
    const id = `${BUILTIN}${c.req.param('name')}`
    if (!Object.hasOwn(builtinTemplates, id)) return apiError(c, 404, 'not_found', `내장 템플릿이 없습니다: ${id}`)
    return c.json(builtinTemplates[id])
  })
  return app
}
