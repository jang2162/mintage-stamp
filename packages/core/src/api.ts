import type { OutputKey } from './expand.ts'

/** 서버 HTTP API 의 수준. 호환되지 않게 바뀔 때만 올린다. */
export const API_LEVEL = 1

export type HealthResponse = { ok: true; version: string; api: number; core: string; renderer: string }

/** locale 은 공통 판이면 '*' */
export type SourceInfo = { slot: string; locale: string; hash: string; version: number; contentType: string; updatedAt: string }

/** path 는 레포 기준 전체 경로(GeneratedFile.name) */
export type OutputFile = { path: string; hash: string; contentType: string; size: number }

export type OutputStatus = 'pending' | 'done' | 'failed'

/** id 는 outputKeyId(key) */
export type OutputInfo = {
  id: string
  key: OutputKey
  status: OutputStatus
  fingerprint: string
  files: OutputFile[]
  notes: string[]
  error: string | null
  updatedAt: string
}

/** done 은 pending === 0 */
export type JobsResponse = { pending: number; failed: { outputId: string; error: string }[]; done: boolean }

export type ManifestPushResponse = { outputs: number; queued: number; unchanged: number; failed: number; removed: number }

export type ApiError = { error: { code: string; message: string; issues?: { path: string; message: string }[] } }
