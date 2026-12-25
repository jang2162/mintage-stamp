import { templateAssets } from '@mintage/core'
import type { AssetInfo } from '@mintage/core'
import { Hono } from 'hono'
import { requireScope, type AppEnv } from '../auth.ts'
import { apiError, pagedJson } from '../http/shape.ts'
import type { BlobStore } from '../blobs.ts'
import { loadProjectTemplates, writeProject } from '../reconcile.ts'
import * as assets from '../repo/assets.ts'
import type { AssetRow } from '../repo/assets.ts'
import { sniffImage } from '../sniff.ts'
import type { OrgTx } from '../tenant.ts'
import { bodyBytes, existingProject, projectNotFound, uploadLimit } from './common.ts'

const PROJECT = 'project/'

/** 자산 해시 → 현재 판이 그것을 쓰는 프로젝트 템플릿 이름(이름순). 읽지 못한 템플릿은 보지 않는다. */
async function usersByAsset(t: OrgTx, blobs: BlobStore, project: string): Promise<Map<string, string[]>> {
  const users = new Map<string, string[]>()
  const loaded = (await loadProjectTemplates(t, blobs, project)).templates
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
  app.get('/:p/assets', requireScope('read', 'project'), existingProject, async (c) => {
    const project = c.req.param('p')
    const { run, blobs } = c.get('org')
    return pagedJson(c, {
      cursor: assets.CURSOR,
      read: (page) =>
        run(async (t) => {
          const users = await usersByAsset(t, blobs, project)
          return (await assets.list(t, project, page)).map((r) => info(r, users))
        }),
      cursorOf: assets.cursorOf,
      item: (a) => a,
    })
  })

  // 원본과 같은 형식 판정(요청의 Content-Type 은 보지 않는다). 같은 바이트는 같은 해시라 다시 올리면 200 으로 그대로 돌려준다.
  // 자산은 템플릿이 쓰기 전까지 산출물에 들지 않으므로 재조정하지 않는다.
  app.put('/:p/assets', requireScope('push', 'project'), existingProject, uploadLimit, async (c) => {
    const project = c.req.param('p')
    const bytes = await bodyBytes(c)
    const contentType = sniffImage(bytes)
    if (!contentType) return apiError(c, 415, 'unsupported_media', 'PNG, JPEG, WebP, SVG 파일만 업로드할 수 있습니다')
    const org = c.get('org')
    const hash = org.blobs.put(bytes)
    const saved = await writeProject(org, project, async (t) => {
      const { row, created } = await assets.put(t, project, { hash, contentType, size: bytes.byteLength })
      return { body: info(row, await usersByAsset(t, org.blobs, project)), created }
    })
    if (!saved) return projectNotFound(c, project)
    return c.json(saved.body, saved.created ? 201 : 200)
  })

  return app
}
