import { PROJECT_PATTERN } from '@mintage/core'
import type { ManifestPushResponse } from '@mintage/core'
import type { Context, MiddlewareHandler } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { apiError, type AppEnv } from '../auth.ts'
import type { BlobStore } from '../blobs.ts'
import type { Db } from '../db.ts'
import { currentFontHashes, inTransaction, reconcile, reconcileAll, type ReconcileDeps } from '../reconcile.ts'
import { presetRegistry } from '../repo/presets.ts'
import * as projects from '../repo/projects.ts'
import type { JobQueue } from '../worker.ts'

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

/** 판이 있는 자원(설정·사용자 프리셋)의 ETag. If-Match 도 이 모양 그대로 비교한다. */
export const etag = (version: number): string => `"v${version}"`

/** 412 version_conflict. 본문 version 은 현재 판이고, 판이 있으면(1 이상) ETag 에도 싣는다. */
export const versionConflict = (c: Context<AppEnv>, version: number, message: string) =>
  c.json({ error: { code: 'version_conflict', message }, version }, 412, version > 0 ? { ETag: etag(version) } : {})

export const bodyBytes = async (c: Context): Promise<Uint8Array> => new Uint8Array(await c.req.arrayBuffer())

/** JSON 본문. 읽지 못하면 undefined. */
export const bodyJson = (c: Context): Promise<unknown> => c.req.json().catch(() => undefined)

/**
 * 재조정에 넘길 의존성. 설정 검증도 같은 presets 를 써야 하므로 설정 라우트도 이것을 받는다.
 * 폰트 해시를 비동기로 구하므로 트랜잭션을 열기 전에 부른다. 받은 뒤의 쓰기는 모두 동기라 다른 요청이 끼지 않는다.
 * presets 는 이 시점의 내장 + 사용자 프리셋이다. 프리셋을 읽고 나서 판을 확인하는 트랜잭션이면 그 안에서 presetRegistry 로 다시 읽는다.
 */
export async function reconcileDeps(c: Context<AppEnv>): Promise<ReconcileDeps & { queue: JobQueue }> {
  const { db, blobs, queue } = writeDeps(c)
  return { db, blobs, queue, fontHashes: await currentFontHashes(db), presets: presetRegistry(db) }
}

/**
 * write 를 먼저 커밋하고, 바뀐 것이 있으면 그 뒤에 프로젝트를 재조정하고 워커를 깨운다.
 * write 가 changed: false 를 돌려주면 재조정도 깨우기도 하지 않는다.
 * 재조정 실패(저장된 설정을 새 core 가 거부하는 등)는 쓰기를 되돌리지 않는다 — 남기고 reconcileError 로 돌려준다.
 * 업로드는 성공으로 답한다. 재조정 결과가 응답인 설정 저장은 이 함수를 쓰지 않는다(저장과 재조정을 한 트랜잭션에 둔다).
 */
export async function writeAndReconcile<T>(
  c: Context<AppEnv>,
  project: string,
  write: () => { value: T; changed: boolean },
): Promise<{ value: T; changed: boolean; counts?: ManifestPushResponse; reconcileError?: unknown }> {
  const deps = await reconcileDeps(c)
  const w = inTransaction(deps.db, write)
  if (!w.changed) return w
  try {
    return { ...w, counts: reconcile({ ...deps, presets: presetRegistry(deps.db) }, project) }
  } catch (reconcileError) {
    console.error(`[reconcile] ${project} 재조정 실패 — 쓰기는 저장됐다`, reconcileError)
    return { ...w, reconcileError }
  } finally {
    deps.queue.kick()
  }
}

/** 모든 프로젝트를 재조정하고 워커를 깨운다. 실패한 프로젝트는 남기고 나머지는 계속 간다. */
export async function reconcileEveryProject(c: Context<AppEnv>) {
  const deps = await reconcileDeps(c)
  const results = reconcileAll(deps)
  for (const r of results) if ('error' in r) console.error(`[reconcile] ${r.project} 재조정 실패`, r.error)
  deps.queue.kick()
  return results
}
