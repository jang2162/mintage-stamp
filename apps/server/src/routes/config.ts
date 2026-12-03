import { ConfigError, parseProjectConfig } from '@mintage/core'
import type { ConfigResponse, ConfigSaveResponse } from '@mintage/core'
import type { Context } from 'hono'
import { Hono } from 'hono'
import { z } from 'zod'
import { apiError, requireScope, type AppEnv } from '../auth.ts'
import { inTransaction, reconcile, templateNames } from '../reconcile.ts'
import * as configs from '../repo/configs.ts'
import { presetRegistry } from '../repo/presets.ts'
import { bodyJson, existingProject, reconcileDeps, uploadLimit } from './common.ts'

const etag = (version: number): string => `"v${version}"`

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
async function save(c: Context<AppEnv>, project: string, ifMatch: string, json: unknown): Promise<SaveResult> {
  // 폰트 해시는 비동기라 트랜잭션 밖에서 먼저 구한다. 그 뒤로는 동기라 다른 요청이 끼지 않는다.
  const deps = await reconcileDeps(c)
  const result = inTransaction(deps.db, (): SaveResult => {
    // 트랜잭션 밖에서 읽은 프리셋은 그 사이 프리셋 저장으로 낡았을 수 있다. 검증과 재조정은 지금 것을 쓴다.
    const d = { ...deps, presets: presetRegistry(deps.db) }
    const now = configs.current(d.db, project)
    const version = now?.version ?? 0
    if (ifMatch !== etag(version)) return { ok: false, conflict: version }
    try {
      parseProjectConfig(json, d.presets, { templateNames: templateNames(d.db, project) })
    } catch (e) {
      if (e instanceof ConfigError) return { ok: false, issues: e.issues }
      throw e
    }
    // 받은 형태로 저장한다 — 재조정이 매번 다시 파싱한다.
    const saved = configs.insert(d.db, project, JSON.stringify(json), c.get('tokenId'))
    return { ok: true, body: { version: saved, ...reconcile(d, project) } }
  })
  if (result.ok) deps.queue.kick()
  return result
}

function respond(c: Context<AppEnv>, result: SaveResult) {
  if (result.ok) return c.json(result.body, 200, { ETag: etag(result.body.version) })
  if ('conflict' in result) {
    const body = {
      error: { code: 'version_conflict', message: `설정의 현재 판은 ${result.conflict} 이다. 다시 받아 고친 뒤 저장한다` },
      version: result.conflict,
    }
    return c.json(body, 412, { ETag: etag(result.conflict) })
  }
  return apiError(c, 422, 'invalid_config', '프로젝트 설정이 올바르지 않다', result.issues)
}

const preconditionRequired = (c: Context<AppEnv>) =>
  apiError(c, 428, 'precondition_required', 'If-Match: "v<판>" 이 필요하다(GET config 의 ETag)')

export function configRoutes(): Hono<AppEnv> {
  const app = new Hono<AppEnv>()

  app.get('/api/v1/projects/:p/config', requireScope('read', 'project'), existingProject, (c) => {
    const project = c.req.param('p')
    const stored = configs.current(c.get('deps').db, project)
    // 프로젝트를 만들 때 판 1 을 함께 만드므로 여기 오지 않는다.
    if (!stored) return apiError(c, 404, 'not_found', `설정이 없다: ${project}`)
    return configResponse(c, stored)
  })

  app.put('/api/v1/projects/:p/config', requireScope('push', 'project'), existingProject, uploadLimit, async (c) => {
    const ifMatch = c.req.header('If-Match')
    if (ifMatch === undefined) return preconditionRequired(c)
    const json = await bodyJson(c)
    if (json === undefined) {
      return apiError(c, 422, 'invalid_config', '본문이 JSON 이 아니다', [{ path: '', message: 'JSON 을 읽을 수 없습니다' }])
    }
    return respond(c, await save(c, c.req.param('p'), ifMatch, json))
  })

  app.get('/api/v1/projects/:p/config/versions', requireScope('read', 'project'), existingProject, (c) =>
    c.json(configs.list(c.get('deps').db, c.req.param('p'))),
  )

  app.get('/api/v1/projects/:p/config/versions/:v', requireScope('read', 'project'), existingProject, (c) => {
    const project = c.req.param('p')
    const v = c.req.param('v')
    if (!/^[1-9][0-9]{0,8}$/.test(v)) return apiError(c, 400, 'invalid_request', `판 번호가 올바르지 않다: ${v}`)
    const stored = configs.get(c.get('deps').db, project, Number(v))
    if (!stored) return apiError(c, 404, 'not_found', `설정 판이 없다: ${project} v${v}`)
    return configResponse(c, stored)
  })

  // 옛 판의 내용으로 새 판을 만든다. 판 확인·검증·재조정은 PUT 과 같다.
  app.post('/api/v1/projects/:p/config/revert', requireScope('push', 'project'), existingProject, async (c) => {
    const project = c.req.param('p')
    const parsed = RevertBody.safeParse(await bodyJson(c))
    if (!parsed.success) return apiError(c, 400, 'invalid_request', '본문은 { version: 판 번호, ifMatch: "v<판>" } 이다')
    const { version, ifMatch } = parsed.data
    if (ifMatch === undefined) return preconditionRequired(c)
    const old = configs.get(c.get('deps').db, project, version)
    if (!old) return apiError(c, 404, 'not_found', `설정 판이 없다: ${project} v${version}`)
    return respond(c, await save(c, project, ifMatch, JSON.parse(old.json)))
  })

  return app
}
