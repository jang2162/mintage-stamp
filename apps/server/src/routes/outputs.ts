import type { OutputFile, OutputInfo } from '@mintage/core'
import { Hono } from 'hono'
import { apiError, requireScope, type AppEnv } from '../auth.ts'
import type { BlobStore } from '../blobs.ts'
import * as outputs from '../repo/outputs.ts'
import { existingProject, writeDeps } from './common.ts'

function toInfo(o: outputs.OutputRow): OutputInfo {
  return {
    id: o.id,
    key: JSON.parse(o.keyJson),
    status: o.status as OutputInfo['status'],
    fingerprint: o.fingerprint,
    files: JSON.parse(o.filesJson) as OutputFile[],
    filesFingerprint: o.filesFingerprint,
    notes: JSON.parse(o.notesJson) as string[],
    error: o.error,
    updatedAt: o.updatedAt,
  }
}

function blobResponse(blobs: BlobStore, file: OutputFile): Response | undefined {
  if (!blobs.has(file.hash)) return undefined
  return new Response(blobs.get(file.hash) as Uint8Array<ArrayBuffer>, {
    headers: { 'content-type': file.contentType, etag: `"${file.hash}"`, 'cache-control': 'no-store' },
  })
}

export function outputRoutes(): Hono<AppEnv> {
  const app = new Hono<AppEnv>()
  app.get('/api/v1/projects/:p/outputs', requireScope('read'), existingProject, (c) =>
    c.json(outputs.list(c.get('deps').db, c.req.param('p')).map(toInfo)),
  )

  app.get('/api/v1/projects/:p/outputs/:id/files', requireScope('read'), existingProject, (c) => {
    const { db, blobs } = writeDeps(c)
    const id = c.req.param('id')
    const path = c.req.query('path')
    if (path === undefined) return apiError(c, 400, 'invalid_request', 'path 쿼리가 필요하다')
    const row = outputs.get(db, c.req.param('p'), id)
    const file = row ? (JSON.parse(row.filesJson) as OutputFile[]).find((f) => f.path === path) : undefined
    const res = file ? blobResponse(blobs, file) : undefined
    return res ?? apiError(c, 404, 'not_found', `산출물 파일이 없다: ${id} ${path}`)
  })

  // CLI 는 목록의 해시로 바이트를 바로 받는다.
  app.get('/api/v1/blobs/:hash', requireScope('read'), (c) => {
    const { blobs } = writeDeps(c)
    const hash = c.req.param('hash')
    if (!blobs.has(hash)) return apiError(c, 404, 'not_found', `blob 이 없다: ${hash}`)
    return new Response(blobs.get(hash) as Uint8Array<ArrayBuffer>, {
      headers: { 'content-type': 'application/octet-stream', etag: `"${hash}"`, 'cache-control': 'no-store' },
    })
  })
  return app
}
