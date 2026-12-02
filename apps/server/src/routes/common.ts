import { PROJECT_PATTERN } from '@mintage/core'
import type { ManifestPushResponse } from '@mintage/core'
import type { Context, MiddlewareHandler } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { apiError, type AppEnv } from '../auth.ts'
import type { BlobStore } from '../blobs.ts'
import type { Db } from '../db.ts'
import { currentFontHashes, inTransaction, reconcile, reconcileAll, type ReconcileDeps } from '../reconcile.ts'
import * as projects from '../repo/projects.ts'
import type { JobQueue } from '../worker.ts'

/** 자리·템플릿 이름. 경로 한 칸에 들어가고 파일 이름으로도 안전한 글자만 받는다. */
export const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/

/** 쓰기 라우트가 쓰는 의존성. 없으면 설정 오류이므로 500 으로 드러낸다. */
export function writeDeps(c: Context<AppEnv>): { db: Db; blobs: BlobStore; queue: JobQueue } {
  const { db, blobs, queue } = c.get('deps')
  if (!blobs || !queue) throw new Error('쓰기 라우트에는 blobs 와 queue 가 필요하다')
  return { db, blobs, queue }
}

/** :p 가 slug 규칙에 맞고 등록된 프로젝트인지 본다. */
export const existingProject: MiddlewareHandler<AppEnv> = async (c, next) => {
  const p = c.req.param('p') ?? ''
  if (!PROJECT_PATTERN.test(p)) return apiError(c, 400, 'invalid_request', `프로젝트 slug 가 올바르지 않다: ${p}`)
  if (!projects.exists(c.get('deps').db, p)) return apiError(c, 404, 'not_found', `프로젝트가 없다: ${p}`)
  await next()
}

/** 업로드 본문 한도(설정의 maxUploadBytes). 넘으면 413. */
export const uploadLimit: MiddlewareHandler<AppEnv> = (c, next) =>
  bodyLimit({
    maxSize: c.get('deps').config.maxUploadBytes,
    onError: (c) => apiError(c, 413, 'payload_too_large', `본문이 ${c.get('deps').config.maxUploadBytes} 바이트를 넘는다`),
  })(c, next)

export const bodyBytes = async (c: Context): Promise<Uint8Array> => new Uint8Array(await c.req.arrayBuffer())

/** JSON 본문. 읽지 못하면 undefined. */
export const bodyJson = (c: Context): Promise<unknown> => c.req.json().catch(() => undefined)

async function reconcileDeps(c: Context<AppEnv>): Promise<ReconcileDeps & { queue: JobQueue }> {
  const { db, blobs, queue } = writeDeps(c)
  return { db, blobs, queue, fontHashes: await currentFontHashes(db) }
}

/**
 * write 와 그 프로젝트의 재조정을 한 트랜잭션으로 돌리고 워커를 깨운다.
 * write 가 changed: false 를 돌려주면(바뀐 것이 없으면) 재조정도 깨우기도 하지 않는다.
 * 재조정이 실패하면 write 도 되돌린다 — 저장됐는데 산출물이 따라오지 않은 상태를 남기지 않는다.
 */
export async function writeAndReconcile<T>(
  c: Context<AppEnv>,
  project: string,
  write: () => { value: T; changed: boolean },
): Promise<{ value: T; changed: boolean; counts: ManifestPushResponse | undefined }> {
  // 폰트 해시는 비동기라 트랜잭션 밖에서 먼저 구한다. 트랜잭션 안에는 await 가 없다.
  const deps = await reconcileDeps(c)
  const out = inTransaction(deps.db, () => {
    const w = write()
    return { ...w, counts: w.changed ? reconcile(deps, project) : undefined }
  })
  if (out.changed) deps.queue.kick()
  return out
}

/** 모든 프로젝트를 재조정하고 워커를 깨운다. 실패한 프로젝트는 남기고 나머지는 계속 간다. */
export async function reconcileEveryProject(c: Context<AppEnv>) {
  const deps = await reconcileDeps(c)
  const results = reconcileAll(deps)
  for (const r of results) if ('error' in r) console.error(`[reconcile] ${r.project} 재조정 실패`, r.error)
  deps.queue.kick()
  return results
}
