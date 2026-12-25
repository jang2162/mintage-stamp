import { ConfigError, parseProjectConfig } from '@mintage/core'
import type { ConfigResponse, ConfigSaveResponse } from '@mintage/core'
import type { Context } from 'hono'
import { Hono } from 'hono'
import { z } from 'zod'
import { requireScope, type AppEnv } from '../auth.ts'
import { apiError, pagedJson } from '../http/shape.ts'
import { templateNames, writeProject } from '../reconcile.ts'
import * as configs from '../repo/configs.ts'
import { presetRegistry } from '../repo/presets.ts'
import { bodyJson, etag, existingProject, projectNotFound, reconcileNow, uploadLimit, VERSION_CURSOR, versionConflict } from './common.ts'

const RevertBody = z.object({ version: z.number().int().min(1), ifMatch: z.string().optional() })

function configResponse(c: Context<AppEnv>, stored: configs.StoredConfig) {
  const body: ConfigResponse = { version: stored.version, config: JSON.parse(stored.json) }
  return c.json(body, 200, { ETag: etag(stored.version) })
}

type SaveResult =
  | { ok: true; body: ConfigSaveResponse }
  | { ok: false; conflict: number }
  | { ok: false; issues: { path: string; message: string }[] }

/**
 * 판 확인 → 검증 → 새 판 삽입 → 재조정을 한 트랜잭션으로 한다. 판 확인과 삽입 사이에 다른 저장이 끼지 않고,
 * 어느 단계든 실패하면(재조정이 던지는 것 포함) 아무것도 바뀌지 않는다.
 * ifMatch 는 「"v<판>"」 그대로 비교한다 — 형식이 다르면 판이 맞지 않는 것으로 본다.
 */
async function save(c: Context<AppEnv>, project: string, ifMatch: string, json: unknown): Promise<SaveResult | undefined> {
  const result = await writeProject(c.get('org'), project, async (t): Promise<SaveResult> => {
    const now = await configs.current(t, project)
    const version = now?.version ?? 0
    if (ifMatch !== etag(version)) return { ok: false, conflict: version }
    try {
      parseProjectConfig(json, await presetRegistry(t), { templateNames: await templateNames(t, project) })
    } catch (e) {
      if (e instanceof ConfigError) return { ok: false, issues: e.issues }
      throw e
    }
    // 받은 형태로 저장한다 — 재조정이 매번 다시 파싱한다.
    const saved = await configs.insert(t, project, JSON.stringify(json), c.get('tokenId'))
    return { ok: true, body: { version: saved, ...(await reconcileNow(c, t, project)) } }
  })
  if (result?.ok) c.get('deps').queue.kick()
  return result
}

function respond(c: Context<AppEnv>, project: string, result: SaveResult | undefined) {
  if (!result) return projectNotFound(c, project)
  if (result.ok) return c.json(result.body, 200, { ETag: etag(result.body.version) })
  if ('conflict' in result) {
    return versionConflict(c, result.conflict, `다른 곳에서 설정을 변경했습니다(현재 버전 ${result.conflict}). 다시 불러온 뒤 저장하세요`)
  }
  return apiError(c, 422, 'invalid_config', '프로젝트 설정이 올바르지 않습니다', result.issues)
}

const preconditionRequired = (c: Context<AppEnv>) =>
  apiError(c, 428, 'precondition_required', 'If-Match: "v<버전>"이 필요합니다(GET config의 ETag)')

export function configRoutes(): Hono<AppEnv> {
  const app = new Hono<AppEnv>()

  app.get('/:p/config', requireScope('read', 'project'), existingProject, async (c) => {
    const project = c.req.param('p')
    const stored = await c.get('org').run((t) => configs.current(t, project))
    // 프로젝트를 만들 때 판 1 을 함께 만드므로 여기 오지 않는다.
    if (!stored) return apiError(c, 404, 'not_found', `설정이 없습니다: ${project}`)
    return configResponse(c, stored)
  })

  app.put('/:p/config', requireScope('push', 'project'), existingProject, uploadLimit, async (c) => {
    const ifMatch = c.req.header('If-Match')
    if (ifMatch === undefined) return preconditionRequired(c)
    const json = await bodyJson(c)
    if (json === undefined) {
      return apiError(c, 422, 'invalid_config', 'JSON 형식이 올바르지 않습니다', [{ path: '', message: 'JSON을 읽을 수 없습니다' }])
    }
    const project = c.req.param('p')
    return respond(c, project, await save(c, project, ifMatch, json))
  })

  app.get('/:p/config/versions', requireScope('read', 'project'), existingProject, async (c) =>
    pagedJson(c, {
      cursor: VERSION_CURSOR,
      read: (page) => c.get('org').run((t) => configs.list(t, c.req.param('p'), page)),
      cursorOf: (v) => String(v.version),
      item: (v) => v,
    }),
  )

  app.get('/:p/config/versions/:v', requireScope('read', 'project'), existingProject, async (c) => {
    const project = c.req.param('p')
    const v = c.req.param('v')
    if (!/^[1-9][0-9]{0,8}$/.test(v)) return apiError(c, 400, 'invalid_request', `버전 번호가 올바르지 않습니다: ${v}`)
    const stored = await c.get('org').run((t) => configs.get(t, project, Number(v)))
    if (!stored) return apiError(c, 404, 'not_found', `설정 버전이 없습니다: ${project} v${v}`)
    return configResponse(c, stored)
  })

  // 옛 판의 내용으로 새 판을 만든다. 판 확인·검증·재조정은 PUT 과 같다.
  app.post('/:p/config/revert', requireScope('push', 'project'), existingProject, async (c) => {
    const project = c.req.param('p')
    const parsed = RevertBody.safeParse(await bodyJson(c))
    if (!parsed.success) return apiError(c, 400, 'invalid_request', '본문은 { version: 버전 번호, ifMatch: "v<버전>" }이어야 합니다')
    const { version, ifMatch } = parsed.data
    if (ifMatch === undefined) return preconditionRequired(c)
    const old = await c.get('org').run((t) => configs.get(t, project, version))
    if (!old) return apiError(c, 404, 'not_found', `설정 버전이 없습니다: ${project} v${version}`)
    return respond(c, project, await save(c, project, ifMatch, JSON.parse(old.json)))
  })

  return app
}
