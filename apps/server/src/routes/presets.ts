import { ConfigError, CUSTOM_PRESET_PREFIX, formatPresetTable, parsePresetDef, parseProjectConfig, SLOT_PATTERN } from '@mintage/core'
import type { ConfigIssue, CustomPresetResponse, Preset, PresetInfo, PresetSaveResponse, PresetUser } from '@mintage/core'
import type { Context } from 'hono'
import { Hono } from 'hono'
import { apiError, requireScope, type AppEnv } from '../auth.ts'
import { templateNames } from '../reconcile.ts'
import * as configs from '../repo/configs.ts'
import { lockOrg, lockProject } from '../repo/locks.ts'
import * as presets from '../repo/presets.ts'
import { bodyJson, etag, reconcileNow, uploadLimit, versionConflict } from './common.ts'
import { prefersText } from './llms.ts'

function info(p: Preset, users: Map<string, PresetUser[]>): PresetInfo {
  return { ...p, builtin: !p.id.startsWith(CUSTOM_PRESET_PREFIX), usedBy: users.get(p.id) ?? [] }
}

/** 프로젝트 토큰에는 자기 프로젝트의 사용처만 보인다. 다른 프로젝트 이름을 알 필요가 없다(GET /projects 를 막은 것과 같은 이유). */
async function visibleUsers(c: Context<AppEnv>): Promise<Map<string, PresetUser[]>> {
  const users = await c.get('org').run(presets.usersByPreset)
  const own = c.get('tokenProject')
  if (own === null) return users
  return new Map([...users].map(([id, list]) => [id, list.filter((u) => u.project === own)]))
}

function conflict(c: Context<AppEnv>, version: number) {
  const message =
    version === 0
      ? '그 사용자 프리셋은 없다. 만들려면 If-None-Match: * 로 보낸다'
      : `프리셋의 현재 판은 ${version} 이다. 다시 받아 고친 뒤 저장한다`
  return versionConflict(c, version, message)
}

const badName = (c: Context<AppEnv>, name: string) =>
  apiError(c, 400, 'invalid_request', `사용자 프리셋 이름이 올바르지 않다(${SLOT_PATTERN.source}): ${name}`)

type SaveResult =
  | { ok: true; created: boolean; body: PresetSaveResponse }
  | { ok: false; conflict: number }
  | { ok: false; issues: ConfigIssue[] }
  | { ok: false; broken: { project: string; issues: ConfigIssue[] }[] }

export function presetRoutes(): Hono<AppEnv> {
  const app = new Hono<AppEnv>()

  app.get('/api/v1/presets', requireScope('read', 'global-read'), async (c) => {
    const list = (await c.get('org').run(presets.presetRegistry)).list()
    if (c.req.query('format') === 'table' || prefersText(c.req.header('accept'))) {
      return c.body(formatPresetTable(list), 200, { 'content-type': 'text/plain; charset=utf-8' })
    }
    const users = await visibleUsers(c)
    return c.json(list.map((p) => info(p, users)))
  })

  // 내장 id 에는 / 가 들어 있을 수 있어(github/social-preview) 인코딩해 보낸다. custom/<name> 도 이 길로 읽힌다.
  app.get('/api/v1/presets/:id', requireScope('read', 'global-read'), async (c) => {
    const id = c.req.param('id')
    const p = (await c.get('org').run(presets.presetRegistry)).get(id)
    if (!p) return apiError(c, 404, 'not_found', `프리셋이 없다: ${id}`)
    return c.json(info(p, await visibleUsers(c)))
  })

  // 쓰기는 custom/<name> 으로만 한다. 내장 프리셋은 읽기 전용이다.
  app.on(['PUT', 'DELETE'], '/api/v1/presets/:id', requireScope('admin', 'global-write'), (c) => {
    c.header('Allow', 'GET')
    return apiError(c, 405, 'method_not_allowed', `내장 프리셋은 고칠 수 없다. 복제해 ${CUSTOM_PRESET_PREFIX}<name> 으로 만든다`)
  })

  app.get('/api/v1/presets/custom/:name', requireScope('read', 'global-read'), async (c) => {
    const name = c.req.param('name')
    if (!SLOT_PATTERN.test(name)) return badName(c, name)
    const stored = await c.get('org').run((t) => presets.get(t, name))
    if (!stored) return apiError(c, 404, 'not_found', `사용자 프리셋이 없다: ${presets.customId(name)}`)
    const body: CustomPresetResponse = { version: stored.version, preset: JSON.parse(stored.json) }
    return c.json(body, 200, { ETag: etag(stored.version) })
  })

  /**
   * 판 확인 → 검증 → (쓰는 프로젝트의 현재 설정을 새 레지스트리로 다시 검증) → 저장 → 쓰는 프로젝트만 재조정을 한 트랜잭션으로 한다.
   * 어느 단계든 실패하면 아무것도 바뀌지 않는다.
   */
  app.put('/api/v1/presets/custom/:name', requireScope('admin', 'global-write'), uploadLimit, async (c) => {
    const name = c.req.param('name')
    if (!SLOT_PATTERN.test(name)) return badName(c, name)
    const ifMatch = c.req.header('If-Match')
    const create = c.req.header('If-None-Match') === '*'
    if (ifMatch === undefined && !create) {
      return apiError(c, 428, 'precondition_required', '만들기는 If-None-Match: *, 고치기는 If-Match: "v<판>" 이 필요하다')
    }
    const json = await bodyJson(c)
    if (json === undefined) {
      return apiError(c, 422, 'invalid_preset', '본문이 JSON 이 아니다', [{ path: '', message: 'JSON 을 읽을 수 없습니다' }])
    }
    const id = presets.customId(name)
    const result = await c.get('org').run(async (t): Promise<SaveResult> => {
      // 이 뒤로 조직의 어느 프로젝트도 설정을 바꿀 수 없다. 새로 쓰기 시작하는 프로젝트를 놓치지 않는다.
      await lockOrg(t, 'exclusive')
      const now = await presets.get(t, name)
      const version = now?.version ?? 0
      if (ifMatch !== undefined ? now === null || ifMatch !== etag(version) : now !== null) return { ok: false, conflict: version }
      let def
      try {
        def = parsePresetDef(json)
      } catch (e) {
        if (e instanceof ConfigError) return { ok: false, issues: e.issues }
        throw e
      }
      const stored = JSON.stringify(def)
      const others = (await presets.list(t)).filter((r) => r.name !== name)
      const registry = presets.registryOf([...others, { name, version: version + 1, json: stored }])
      const users = [...new Set((await presets.usedBy(t, id)).map((u) => u.project))]
      const broken: { project: string; issues: ConfigIssue[] }[] = []
      for (const project of users) {
        const config = await configs.current(t, project)
        if (!config) continue
        try {
          parseProjectConfig(JSON.parse(config.json), registry, { templateNames: await templateNames(t, project) })
        } catch (e) {
          if (e instanceof ConfigError) broken.push({ project, issues: e.issues })
          else throw e
        }
      }
      if (broken.length > 0) return { ok: false, broken }

      const saved = now === null ? (await presets.insert(t, name, stored), 1) : await presets.update(t, name, stored, version)
      // 판 확인과 같은 트랜잭션이라 여기서 판이 어긋날 수 없다.
      if (saved === null) throw new Error(`프리셋 판이 트랜잭션 안에서 바뀌었다: ${id}`)
      const projects: { project: string; queued: number }[] = []
      for (const project of users.sort()) {
        await lockProject(t, project)
        projects.push({ project, queued: (await reconcileNow(c, t, project)).queued })
      }
      return { ok: true, created: now === null, body: { version: saved, projects } }
    })

    if (result.ok) {
      if (result.body.projects.length > 0) c.get('deps').queue.kick()
      return c.json(result.body, result.created ? 201 : 200, { ETag: etag(result.body.version) })
    }
    if ('conflict' in result) return conflict(c, result.conflict)
    if ('issues' in result) return apiError(c, 422, 'invalid_preset', '프리셋이 올바르지 않다', result.issues)
    const projects = result.broken.map((b) => b.project).join(', ')
    return c.json(
      {
        error: { code: 'preset_breaks_config', message: `이 프리셋을 쓰는 프로젝트 설정이 검증에 실패한다: ${projects}` },
        projects: result.broken,
      },
      422,
    )
  })

  app.delete('/api/v1/presets/custom/:name', requireScope('admin', 'global-write'), async (c) => {
    const name = c.req.param('name')
    if (!SLOT_PATTERN.test(name)) return badName(c, name)
    const ifMatch = c.req.header('If-Match')
    if (ifMatch === undefined) return apiError(c, 428, 'precondition_required', 'If-Match: "v<판>" 이 필요하다(GET 의 ETag)')
    const id = presets.customId(name)
    return c.get('org').run(async (t) => {
      await lockOrg(t, 'exclusive')
      const now = await presets.get(t, name)
      if (!now) return apiError(c, 404, 'not_found', `사용자 프리셋이 없다: ${id}`)
      if (ifMatch !== etag(now.version)) return conflict(c, now.version)
      const usedBy = await presets.usedBy(t, id)
      if (usedBy.length > 0) {
        const where = usedBy.map((u) => `${u.project}/${u.profile}`).join(', ')
        return c.json({ error: { code: 'preset_in_use', message: `이 프리셋을 쓰는 설정이 있다: ${where}` }, usedBy }, 409)
      }
      await presets.remove(t, name, now.version)
      return c.body(null, 204)
    })
  })

  return app
}
