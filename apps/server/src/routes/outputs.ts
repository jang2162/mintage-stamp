import type { ExpandedOutput, OutputFile, OutputInfo } from '@mintage/core'
import { Hono } from 'hono'
import { requireScope, type AppEnv } from '../auth.ts'
import { apiError, listJson } from '../http/shape.ts'
import type { BlobStore } from '../blobs.ts'
import * as outputs from '../repo/outputs.ts'
import * as projects from '../repo/projects.ts'
import { existingProject } from './common.ts'

function toInfo(o: outputs.OutputRow): OutputInfo {
  // 경로 풀이에 필요한 값은 전개 결과에 있다(전개 오류로 failed 인 행도 갖는다).
  const e = JSON.parse(o.expandedJson) as ExpandedOutput
  return {
    id: o.id,
    key: JSON.parse(o.keyJson),
    status: o.status as OutputInfo['status'],
    bundle: e.bundle,
    localeDir: e.localeDir,
    format: e.format,
    fingerprint: o.fingerprint,
    files: JSON.parse(o.filesJson) as OutputFile[],
    filesFingerprint: o.filesFingerprint,
    notes: JSON.parse(o.notesJson) as string[],
    error: o.error,
    updatedAt: o.updatedAt,
  }
}

/**
 * 사용자가 올린 바이트를 앱과 같은 출처로 내보낼 때 붙이는 헤더. SVG·HTML 이 문서로 열려도 스크립트가 돌지 않게
 * sandbox CSP 를 주고(불투명 출처라 세션 쿠키를 실은 같은 출처 요청도 못 한다), 내용 추측을 끈다.
 * `<img src>` 미리보기는 CSP 와 무관하게 그대로 된다. 문서로 해석될 수 있는 형식은 아예 내려받기로 보낸다.
 */
export function blobHeaders(contentType: string, filename?: string): Record<string, string> {
  const headers: Record<string, string> = {
    'content-type': contentType,
    'content-security-policy': "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox",
    'x-content-type-options': 'nosniff',
  }
  if (isDocumentType(contentType)) {
    headers['content-disposition'] = filename && /^[\w.-]+$/.test(filename) ? `attachment; filename="${filename}"` : 'attachment'
  }
  return headers
}

function isDocumentType(contentType: string): boolean {
  const type = contentType.split(';')[0]!.trim().toLowerCase()
  return type === 'image/svg+xml' || type === 'text/html' || type === 'application/xhtml+xml'
}

function blobResponse(blobs: BlobStore, file: OutputFile): Response | undefined {
  if (!blobs.has(file.hash)) return undefined
  return new Response(blobs.get(file.hash) as Uint8Array<ArrayBuffer>, {
    headers: { ...blobHeaders(file.contentType, file.name), etag: `"${file.hash}"`, 'cache-control': 'no-store' },
  })
}

/** 해시 주소라 내용이 바뀌지 않는다. 토큰·세션으로 받은 것이라 공유 캐시에는 두지 않는다. */
function immutableBlob(blobs: BlobStore, hash: string, contentType: string): Response {
  return new Response(blobs.get(hash) as Uint8Array<ArrayBuffer>, {
    headers: { ...blobHeaders(contentType), etag: `"${hash}"`, 'cache-control': 'private, max-age=31536000, immutable' },
  })
}

export function outputRoutes(): Hono<AppEnv> {
  const app = new Hono<AppEnv>()
  app.get('/:p/outputs', requireScope('read', 'project'), existingProject, async (c) =>
    listJson(c, (await c.get('org').run((t) => outputs.list(t, c.req.param('p')))).map(toInfo)),
  )

  app.get('/:p/outputs/:id/files', requireScope('read', 'project'), existingProject, async (c) => {
    const { run, blobs } = c.get('org')
    const id = c.req.param('id')
    const name = c.req.query('name')
    if (name === undefined) return apiError(c, 400, 'invalid_request', 'name 쿼리가 필요합니다')
    const row = await run((t) => outputs.get(t, c.req.param('p'), id))
    const file = row ? (JSON.parse(row.filesJson) as OutputFile[]).find((f) => f.name === name) : undefined
    const res = file ? blobResponse(blobs, file) : undefined
    return res ?? apiError(c, 404, 'not_found', `산출물 파일이 없습니다: ${id} ${name}`)
  })

  // CLI pull 과 화면 미리보기가 쓴다. 그 프로젝트가 쓰는 해시가 아니면 blob 이 있어도 404 다(있다는 사실도 알리지 않는다).
  app.get('/:p/blobs/:hash', requireScope('read', 'project'), existingProject, async (c) => {
    const { run, blobs } = c.get('org')
    const hash = c.req.param('hash')
    const contentType = await run((t) => projects.blobContentType(t, c.req.param('p'), hash))
    if (contentType === undefined || !blobs.has(hash)) return apiError(c, 404, 'not_found', `파일이 없습니다: ${hash}`)
    return immutableBlob(blobs, hash, contentType)
  })
  return app
}

export function blobRoutes(): Hono<AppEnv> {
  const app = new Hono<AppEnv>()
  // 해시로 바이트를 바로 받는다. 해시만 알면 남의 프로젝트 것도 읽히므로 모든 프로젝트 토큰만 쓴다.
  app.get('/:hash', requireScope('read', 'global-write'), (c) => {
    const { blobs } = c.get('org')
    const hash = c.req.param('hash')
    if (!blobs.has(hash)) return apiError(c, 404, 'not_found', `파일이 없습니다: ${hash}`)
    return immutableBlob(blobs, hash, 'application/octet-stream')
  })
  return app
}
