import { PROJECT_PATTERN } from '@mintage/core'
import type { ManifestPushResponse } from '@mintage/core'
import type { Context, MiddlewareHandler } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { type AppEnv } from '../auth.ts'
import { apiError } from '../http/shape.ts'
import { loadShared, reconcile, writeProject } from '../reconcile.ts'
import * as projects from '../repo/projects.ts'
import type { OrgTx } from '../tenant.ts'
import { log } from '../log.ts'

/** :p 가 slug 규칙에 맞고 등록된 프로젝트인지 본다. */
export const existingProject: MiddlewareHandler<AppEnv> = async (c, next) => {
  const p = c.req.param('p') ?? ''
  if (!PROJECT_PATTERN.test(p)) return apiError(c, 400, 'invalid_request', `프로젝트 이름이 올바르지 않습니다: ${p}`)
  if (!(await c.get('org').run((t) => projects.exists(t, p)))) return projectNotFound(c, p)
  await next()
}

/** 확인한 뒤 쓰기 전에 지워진 프로젝트에도 같은 답을 낸다. */
export const projectNotFound = (c: Context<AppEnv>, project: string) => apiError(c, 404, 'not_found', `프로젝트가 없습니다: ${project}`)

/** 업로드 본문 한도(설정의 maxUploadBytes). 넘으면 413. */
export const uploadLimit: MiddlewareHandler<AppEnv> = (c, next) =>
  bodyLimit({
    maxSize: c.get('deps').config.maxUploadBytes,
    onError: (c) =>
      apiError(
        c,
        413,
        'payload_too_large',
        `파일이 너무 큽니다. ${c.get('deps').config.maxUploadBytes / 1024 / 1024} MiB까지 업로드할 수 있습니다`,
      ),
  })(c, next)

/** 판이 있는 자원(설정·사용자 프리셋)의 ETag. If-Match 도 이 모양 그대로 비교한다. */
export const etag = (version: number): string => `"v${version}"`

/** 412 version_conflict. 본문 version 은 현재 판이고, 판이 있으면(1 이상) ETag 에도 싣는다. */
export const versionConflict = (c: Context<AppEnv>, version: number, message: string) =>
  apiError(c, 412, 'version_conflict', message, undefined, { extra: { version }, headers: version > 0 ? { ETag: etag(version) } : {} })

/** 판의 목록을 나눠 줄 때의 cursor. 앞 쪽의 마지막 판 번호다. */
export const VERSION_CURSOR = /^[1-9]\d{0,8}$/

export const bodyBytes = async (c: Context): Promise<Uint8Array> => new Uint8Array(await c.req.arrayBuffer())

/** JSON 본문. 읽지 못하면 undefined. */
export const bodyJson = (c: Context): Promise<unknown> => c.req.json().catch(() => undefined)

/** 저장과 재조정을 한 트랜잭션에서 할 때의 재조정. 프리셋과 글꼴을 지금 것으로 읽는다. */
export async function reconcileNow(c: Context<AppEnv>, t: OrgTx, project: string): Promise<ManifestPushResponse> {
  return reconcile(t, { blobs: c.get('org').blobs, ...(await loadShared(t)) }, project)
}

/**
 * write 를 먼저 커밋하고, 바뀐 것이 있으면 그 뒤에 프로젝트를 재조정하고 워커를 깨운다.
 * write 가 changed: false 를 돌려주면 재조정도 깨우기도 하지 않는다. 프로젝트가 없으면 undefined.
 * 재조정 실패(저장된 설정을 새 core 가 거부하는 등)는 쓰기를 되돌리지 않는다. 남기고 업로드는 성공으로 답한다.
 * 재조정 결과가 응답인 설정 저장은 이 함수를 쓰지 않는다(저장과 재조정을 한 트랜잭션에 둔다).
 */
export async function writeAndReconcile<T>(
  c: Context<AppEnv>,
  project: string,
  write: (t: OrgTx) => Promise<{ value: T; changed: boolean }>,
): Promise<{ value: T; changed: boolean } | undefined> {
  const org = c.get('org')
  const w = await writeProject(org, project, write)
  if (!w?.changed) return w
  try {
    await writeProject(org, project, (t) => reconcileNow(c, t, project))
  } catch (e) {
    log.error(`[reconcile] ${project}: 저장했지만 산출물을 다시 맞추지 못했습니다`, e)
  } finally {
    c.get('deps').queue.kick()
  }
  return w
}
