import { isLocaleCode, SLOT_PATTERN } from '@mintage/core'
import type { ManifestPushResponse, SourceInfo, SourceVersionInfo } from '@mintage/core'
import type { Context } from 'hono'
import { Hono } from 'hono'
import { requireScope, type AppEnv } from '../auth.ts'
import { apiError, listJson, pagedJson } from '../http/shape.ts'
import { writeProject } from '../reconcile.ts'
import * as sources from '../repo/sources.ts'
import type { SourceRow } from '../repo/sources.ts'
import { sniffImage } from '../sniff.ts'
import { bodyBytes, existingProject, projectNotFound, reconcileNow, uploadLimit, writeAndReconcile } from './common.ts'

/** 공통 판(언어 없이 올린 원본)의 locale. */
const COMMON = '*'

const info = (r: SourceRow): SourceInfo => ({
  slot: r.slot,
  locale: r.locale,
  hash: r.hash,
  version: r.version,
  contentType: r.contentType,
  updatedAt: r.createdAt,
})

const versionInfo = (r: SourceRow): SourceVersionInfo => ({
  locale: r.locale,
  version: r.version,
  hash: r.hash,
  contentType: r.contentType,
  size: r.size,
  updatedAt: r.createdAt,
})

const badSlot = (c: Context<AppEnv>, slot: string) => apiError(c, 400, 'invalid_request', `슬롯 이름이 올바르지 않습니다: ${slot}`)

export function sourceRoutes(): Hono<AppEnv> {
  const app = new Hono<AppEnv>()

  app.get('/:p/sources', requireScope('read', 'project'), existingProject, async (c) =>
    listJson(c, (await c.get('org').run((t) => sources.latest(t, c.req.param('p')))).map(info)),
  )

  app.put('/:p/sources/:slot', requireScope('push', 'project'), existingProject, uploadLimit, async (c) => {
    const project = c.req.param('p')
    const slot = c.req.param('slot')
    if (!SLOT_PATTERN.test(slot)) return badSlot(c, slot)
    const locale = c.req.query('locale') ?? COMMON
    if (locale !== COMMON && !isLocaleCode(locale)) {
      return apiError(c, 400, 'invalid_request', `언어 코드가 올바르지 않습니다: ${locale}`)
    }

    const bytes = await bodyBytes(c)
    // 요청의 Content-Type 은 보지 않는다.
    const contentType = sniffImage(bytes)
    if (!contentType) return apiError(c, 415, 'unsupported_media', 'PNG, JPEG, WebP, SVG 파일만 업로드할 수 있습니다')

    const hash = c.get('org').blobs.put(bytes)
    const saved = await writeAndReconcile(c, project, async (t) => {
      const latest = (await sources.latest(t, project)).find((s) => s.slot === slot && s.locale === locale)
      // 같은 바이트를 다시 올리면 판을 늘리지 않는다 — 지문이 그대로이니 작업도 생기지 않는다.
      if (latest?.hash === hash) return { value: latest, changed: false }
      return { value: await sources.put(t, { project, slot, locale, hash, contentType, size: bytes.byteLength }), changed: true }
    })
    if (!saved) return projectNotFound(c, project)
    return c.json({ ...info(saved.value), created: saved.changed }, saved.changed ? 201 : 200)
  })

  // 올린 적 없는 자리는 빈 목록이다(설정이 가리키지만 아직 원본이 없는 자리).
  app.get('/:p/sources/:slot/versions', requireScope('read', 'project'), existingProject, async (c) => {
    const slot = c.req.param('slot')
    if (!SLOT_PATTERN.test(slot)) return badSlot(c, slot)
    return pagedJson(c, {
      cursor: sources.CURSOR,
      read: (page) => c.get('org').run((t) => sources.versions(t, c.req.param('p'), slot, page)),
      cursorOf: (r) => r.cursor,
      item: versionInfo,
    })
  })

  /**
   * 자리의 모든 언어·판을 지우고 재조정한다 — 그 원본을 쓰던 산출물은 「원본 없음」으로 실패한다. blob 은 남긴다.
   * 응답이 재조정 결과이므로 설정 저장처럼 삭제와 재조정을 한 트랜잭션에 둔다(재조정이 던지면 지우지 않는다).
   */
  app.delete('/:p/sources/:slot', requireScope('push', 'project'), existingProject, async (c) => {
    const project = c.req.param('p')
    const slot = c.req.param('slot')
    if (!SLOT_PATTERN.test(slot)) return badSlot(c, slot)
    const counts = await writeProject(c.get('org'), project, async (t): Promise<ManifestPushResponse | null> => {
      if ((await sources.removeSlot(t, project, slot)) === 0) return null
      return reconcileNow(c, t, project)
    })
    if (counts === undefined) return projectNotFound(c, project)
    if (counts === null) return apiError(c, 404, 'not_found', `슬롯이 없습니다: ${slot}`)
    c.get('deps').queue.kick()
    return c.json(counts)
  })

  return app
}
