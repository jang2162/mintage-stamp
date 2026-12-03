import { builtinPresets, ManifestError, parseManifest } from '@mintage/core'
import { Hono } from 'hono'
import { apiError, requireScope, type AppEnv } from '../auth.ts'
import * as manifests from '../repo/manifests.ts'
import { bodyJson, existingProject, uploadLimit, writeAndReconcile, writeDeps } from './common.ts'

export function manifestRoutes(): Hono<AppEnv> {
  const app = new Hono<AppEnv>()
  // push 전에 CLI 가 서버의 현재 선언과 비교한다. 받은 형태 그대로(기본값을 채우기 전) 돌려준다.
  app.get('/api/v1/projects/:p/manifest', requireScope('read'), existingProject, (c) => {
    const project = c.req.param('p')
    const stored = manifests.get(c.get('deps').db, project)
    if (!stored) return apiError(c, 404, 'not_found', `매니페스트가 아직 없다: ${project}`)
    return c.body(stored.json, 200, { 'content-type': 'application/json; charset=utf-8' })
  })
  app.put('/api/v1/projects/:p/manifest', requireScope('push'), existingProject, uploadLimit, async (c) => {
    const project = c.req.param('p')
    const json = await bodyJson(c)
    if (json === undefined) {
      return apiError(c, 422, 'invalid_manifest', '본문이 JSON 이 아니다', [{ path: '', message: 'JSON 을 읽을 수 없습니다' }])
    }
    let manifest
    try {
      manifest = parseManifest(json, builtinPresets)
    } catch (e) {
      if (e instanceof ManifestError) return apiError(c, 422, 'invalid_manifest', 'mintage.json 이 올바르지 않다', e.issues)
      throw e
    }
    if (manifest.project !== project) {
      return apiError(c, 422, 'invalid_manifest', 'mintage.json 의 project 가 경로와 다르다', [
        { path: 'project', message: `경로의 프로젝트(${project})와 다릅니다: ${manifest.project}` },
      ])
    }
    const { db } = writeDeps(c)
    // 기본값을 채우기 전, 받은 형태로 저장한다 — 재조정이 매번 다시 파싱한다.
    const { counts, reconcileError } = await writeAndReconcile(c, project, () => {
      manifests.put(db, project, JSON.stringify(json))
      return { value: undefined, changed: true }
    })
    // 방금 검증한 매니페스트라 여기서 실패하면 서버 쪽 문제다. 응답이 재조정 결과이므로 500 으로 드러낸다.
    if (!counts) throw reconcileError
    return c.json(counts)
  })
  return app
}
