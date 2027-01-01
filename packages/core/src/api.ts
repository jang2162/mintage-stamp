import type { OutputKey } from './output-key.ts'
import type { ProjectConfig } from './project-config.ts'
import type { PresetDef } from './presets/custom.ts'
import type { Preset } from './presets/types.ts'

/** 서버 HTTP API 의 수준. 호환되지 않게 바뀔 때만 올린다. */
export const API_LEVEL = 1

/** orgPaths 는 `/api/v1/orgs/{orgSlug}/…` 를 받는 서버(0.2.0부터)에만 있다. api 를 올리면 옛 CLI 가 모든 명령에서 멈추므로 따로 둔다. */
export type HealthResponse = { ok: true; version: string; api: number; core: string; renderer: string; orgPaths?: true }

/** 새 주소의 목록. nextCursor 가 있으면 `cursor` 로 되보내 다음 쪽을 받는다. */
export type ListResponse<T> = { data: T[]; nextCursor: string | null }

/** locale 은 공통 판이면 '*' */
export type SourceInfo = { slot: string; locale: string; hash: string; version: number; contentType: string; updatedAt: string }

/** name 은 그 산출물 안에서 유일한 파일 이름(GeneratedFile.name). 레포 기준 경로는 CLI 가 resolveOutputPath 로 푼다. */
export type OutputFile = { name: string; hash: string; contentType: string; size: number }

export type OutputStatus = 'pending' | 'done' | 'failed'

/** id 는 outputKeyId(key) */
export type OutputInfo = {
  id: string
  key: OutputKey
  status: OutputStatus
  /** 파일이 여럿인 묶음 프리셋이면 true(받을 경로가 디렉터리여야 한다). */
  bundle: boolean
  /** 경로의 {locale} 에 넣을 값(프리셋 localeMap 적용). 언어 축이 없으면 null. CLI 는 이 값을 따른다. */
  localeDir: string | null
  /** 템플릿 출력의 형식, 묶음이면 null. 아직 생성 전인 산출물의 제안 경로 확장자로 쓴다. */
  format: 'png' | 'jpeg' | null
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

/** GET /projects/:p/config — version 은 ETag "v<판>" 과 같은 값 */
export type ConfigResponse = { version: number; config: ProjectConfig }

/** PUT /projects/:p/config 와 되돌리기의 성공 응답. 재조정 결과를 함께 싣는다. */
export type ConfigSaveResponse = { version: number } & ManifestPushResponse

/** 판 목록의 한 줄. tokenName 은 저장한 토큰의 이름(관리자 토큰으로 저장했으면 null). */
export type ConfigVersionInfo = { version: number; createdAt: string; tokenName: string | null }

export type ApiError = { error: { code: string; message: string; issues?: { path: string; message: string }[] } }

/** 지금 받는 조직의 주소. 조직은 아직 하나다. */
export const ORG_BASE = '/api/v1/orgs/default'

/**
 * 오류 본문을 한 모양으로 읽는다. 조직 주소의 `application/problem+json` 과 로그인·토큰의 `{ error }` 를 모두 받는다. 둘 다 아니면 undefined.
 * 412 의 판이나 409 의 쓰는 곳처럼 덧붙은 필드는 맨 위에 그대로 둔다.
 */
export function readApiError(body: unknown): (ApiError & Record<string, unknown>) | undefined {
  if (typeof body !== 'object' || body === null) return undefined
  if ('error' in body) return body as ApiError & Record<string, unknown>
  const { code, title, userMessage, issues, ...extra } = body as Record<string, unknown>
  if (typeof code !== 'string') return undefined
  const message = typeof userMessage === 'string' ? userMessage : typeof title === 'string' ? title : code
  return { ...extra, error: { code, message, ...(issues ? { issues: issues as { path: string; message: string }[] } : {}) } }
}

/** 프리셋을 설정에서 쓰는 자리. */
export type PresetUser = { project: string; profile: string }

/** GET /presets 의 항목과 GET /presets/:id. builtin 은 코드에 든 읽기 전용 프리셋인지. */
export type PresetInfo = Preset & { builtin: boolean; usedBy: PresetUser[] }

/** GET /presets/custom/:name. preset 은 PUT 본문으로 그대로 다시 보낼 수 있는 모양이다. */
export type CustomPresetResponse = { version: number; preset: PresetDef }

/** PUT /presets/custom/:name. projects 는 이 프리셋을 써서 재조정한 프로젝트와 새로 넣은(또는 대기 중인) 작업 수. */
export type PresetSaveResponse = { version: number; projects: { project: string; queued: number }[] }

/** GET /tokens 의 항목. 해시·평문은 싣지 않는다. project 가 null 이면 모든 프로젝트 토큰이다. */
export type TokenInfo = {
  id: string
  name: string
  scope: 'read' | 'push' | 'admin'
  project: string | null
  createdAt: string
  lastUsedAt: string | null
  /** 저절로 끊기는 시각. 발급한 토큰은 null 이고, 지금은 0.2.x 의 관리자 토큰에만 있다. */
  expiresAt: string | null
}

/** GET /projects 의 항목. updatedAt 은 설정 판·원본·산출물 중 가장 늦은 시각(아무것도 없으면 프로젝트를 만든 시각). */
export type ProjectSummary = {
  name: string
  configVersion: number
  outputs: { done: number; pending: number; failed: number }
  /** 원본이 한 판이라도 있는 자리 수. */
  sourceSlots: number
  updatedAt: string
}

/** GET /projects/:p. recentJobs 는 최근 작업 10개(최신 먼저), status 는 작업 상태(queued·running·done·failed·superseded) 그대로다. */
export type ProjectDetail = ProjectSummary & {
  recentJobs: { outputId: string; status: string; error: string | null; updatedAt: string }[]
}

/** GET /projects/:p/sources/:slot/versions 의 항목. locale 은 공통 판이면 '*', size 는 바이트 수. */
export type SourceVersionInfo = { locale: string; version: number; hash: string; contentType: string; size: number; updatedAt: string }

/** 템플릿을 쓰는 곳. 장이 없는 프로필은 shots 가 null, 장이 있으면 그 템플릿을 쓰는 장 id(설정 순서). */
export type TemplateUser = { profile: string; shots: string[] | null }

/**
 * GET /projects/:p/templates 의 항목. name 은 접두사(builtin/·project/) 없는 이름이고 builtin 으로 가른다.
 * size 는 템플릿의 캔버스 크기다. 크기를 적지 않은 템플릿(출력 크기를 따름)과 읽지 못한 프로젝트 템플릿은 [0, 0].
 * updatedAt 은 내장이면 null, version 은 현재 판(ETag "v<판>" 과 같은 값, 내장이면 0).
 * usedBy 는 현재 설정 판에서 이 템플릿을 쓰는 프로필·장(core templateFor 규칙: 장 → 프로필 → 프리셋 기본).
 */
export type TemplateInfo = {
  name: string
  builtin: boolean
  size: [number, number]
  updatedAt: string | null
  version: number
  usedBy: TemplateUser[]
}

/** PUT /projects/:p/templates/:name 와 되돌리기의 성공 응답. 재조정 결과를 함께 싣는다. */
export type TemplateSaveResponse = { version: number } & ManifestPushResponse

/** GET /projects/:p/templates/:name/versions 의 항목. 설정 판 목록과 같은 모양이다. */
export type TemplateVersionInfo = ConfigVersionInfo

/** GET·PUT /projects/:p/assets 의 항목. usedBy 는 현재 판이 이 자산을 쓰는 프로젝트 템플릿 이름(접두사 없음, 이름순). */
export type AssetInfo = { hash: string; contentType: string; size: number; createdAt: string; usedBy: string[] }

/** GET /fonts 의 항목. builtin 은 렌더러에 든 번들 글꼴(Pretendard)인지. hash 는 번들 글꼴이면 null 일 수 있다. */
export type FontInfo = { name: string; weight: number; style: string; hash: string | null; builtin: boolean }
