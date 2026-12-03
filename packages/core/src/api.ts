import type { OutputKey } from './output-key.ts'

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
  /** 지금 입력의 지문. 전개 오류로 failed 면 ''. */
  fingerprint: string
  /** 마지막으로 성공한 생성의 결과. 입력이 바뀐 뒤(pending)나 생성이 실패한 뒤(failed)에도 옛 결과를 그대로 둔다. */
  files: OutputFile[]
  /**
   * the fingerprint that produced `files`; equals `fingerprint` only when status is done.
   * 아직 만든 적이 없으면 null. 받은 파일의 입력 지문으로 기록할 값은 fingerprint 가 아니라 이것이다.
   */
  filesFingerprint: string | null
  notes: string[]
  error: string | null
  updatedAt: string
}

/** done 은 pending === 0 */
export type JobsResponse = { pending: number; failed: { outputId: string; error: string }[]; done: boolean }

export type ManifestPushResponse = { outputs: number; queued: number; unchanged: number; failed: number; removed: number }

export type ApiError = { error: { code: string; message: string; issues?: { path: string; message: string }[] } }
