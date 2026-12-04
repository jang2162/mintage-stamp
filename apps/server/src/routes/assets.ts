import { templateAssets } from '@mintage/core'
import type { AssetInfo } from '@mintage/core'
import { Hono } from 'hono'
import { apiError, requireScope, type AppEnv } from '../auth.ts'
import type { BlobStore } from '../blobs.ts'
import type { Db } from '../db.ts'
import { inTransaction, loadProjectTemplates } from '../reconcile.ts'
import * as assets from '../repo/assets.ts'
import type { AssetRow } from '../repo/assets.ts'
import { sniffImage } from '../sniff.ts'
import { bodyBytes, existingProject, uploadLimit, writeDeps } from './common.ts'

const PROJECT = 'project/'

/** 자산 해시 → 현재 판이 그것을 쓰는 프로젝트 템플릿 이름(이름순). 읽지 못한 템플릿은 보지 않는다. */
function usersByAsset(db: Db, blobs: BlobStore, project: string): Map<string, string[]> {
  const users = new Map<string, string[]>()
  const loaded = loadProjectTemplates(db, blobs, project).templates
  for (const id of Object.keys(loaded).sort()) {
    if (!id.startsWith(PROJECT)) continue
    for (const hash of templateAssets(loaded[id]!)) users.set(hash, [...(users.get(hash) ?? []), id.slice(PROJECT.length)])
  }
  return users
}

const info = (r: AssetRow, users: Map<string, string[]>): AssetInfo => ({ ...r, usedBy: users.get(r.hash) ?? [] })

export function assetRoutes(): Hono<AppEnv> {
  const app = new Hono<AppEnv>()

  // 올린 순서.
  app.get('/api/v1/projects/:p/assets', requireScope('read', 'project'), existingProject, (c) => {
    const project = c.req.param('p')
    const { db, blobs } = writeDeps(c)
    const users = usersByAsset(db, blobs, project)
    return c.json(assets.list(db, project).map((r) => info(r, users)))
  })

  // 원본과 같은 형식 판정(요청의 Content-Type 은 보지 않는다). 같은 바이트는 같은 해시라 다시 올리면 200 으로 그대로 돌려준다.
  // 자산은 템플릿이 쓰기 전까지 산출물에 들지 않으므로 재조정하지 않는다.
  app.put('/api/v1/projects/:p/assets', requireScope('push', 'project'), existingProject, uploadLimit, async (c) => {
    const project = c.req.param('p')
    const bytes = await bodyBytes(c)
    const contentType = sniffImage(bytes)
    if (!contentType) return apiError(c, 415, 'unsupported_media', 'PNG·JPEG·WebP·SVG 만 받는다')
    const { db, blobs } = writeDeps(c)
    const hash = blobs.put(bytes)
    const { row, created } = inTransaction(db, () => assets.put(db, project, { hash, contentType, size: bytes.byteLength }))
    return c.json(info(row, usersByAsset(db, blobs, project)), created ? 201 : 200)
  })

  return app
}
