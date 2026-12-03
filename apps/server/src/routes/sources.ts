import { isLocaleCode, SLOT_PATTERN } from '@mintage/core'
import type { SourceInfo } from '@mintage/core'
import { Hono } from 'hono'
import { apiError, requireScope, type AppEnv } from '../auth.ts'
import * as sources from '../repo/sources.ts'
import type { SourceRow } from '../repo/sources.ts'
import { sniffImage } from '../sniff.ts'
import { bodyBytes, existingProject, uploadLimit, writeAndReconcile, writeDeps } from './common.ts'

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

export function sourceRoutes(): Hono<AppEnv> {
  const app = new Hono<AppEnv>()

  app.get('/api/v1/projects/:p/sources', requireScope('read', 'project'), existingProject, (c) =>
    c.json(sources.latest(c.get('deps').db, c.req.param('p')).map(info)),
  )

  app.put('/api/v1/projects/:p/sources/:slot', requireScope('push', 'project'), existingProject, uploadLimit, async (c) => {
    const project = c.req.param('p')
    const slot = c.req.param('slot')
    if (!SLOT_PATTERN.test(slot)) return apiError(c, 400, 'invalid_request', `자리 이름이 올바르지 않다: ${slot}`)
    const locale = c.req.query('locale') ?? COMMON
    if (locale !== COMMON && !isLocaleCode(locale)) {
      return apiError(c, 400, 'invalid_request', `언어 코드가 올바르지 않다: ${locale}`)
    }

    const bytes = await bodyBytes(c)
    // 요청의 Content-Type 은 보지 않는다.
    const contentType = sniffImage(bytes)
    if (!contentType) return apiError(c, 415, 'unsupported_media', 'PNG·JPEG·WebP·SVG 만 받는다')

    const { db, blobs } = writeDeps(c)
    const hash = blobs.put(bytes)
    const { value, changed } = await writeAndReconcile(c, project, () => {
      const latest = sources.latest(db, project).find((s) => s.slot === slot && s.locale === locale)
      // 같은 바이트를 다시 올리면 판을 늘리지 않는다 — 지문이 그대로이니 작업도 생기지 않는다.
      if (latest?.hash === hash) return { value: latest, changed: false }
      return { value: sources.put(db, { project, slot, locale, hash, contentType }), changed: true }
    })
    return c.json({ ...info(value), created: changed }, changed ? 201 : 200)
  })

  return app
}
