import type { ColumnType, Generated } from 'kysely'

/** 읽으면 Date 이고, 쓸 때는 ISO 글자도 받는다. */
type Time = ColumnType<Date, Date | string>
type NullableTime = ColumnType<Date | null, Date | string | null | undefined, Date | string | null>
/** bigint 는 정밀도를 잃지 않게 글자로 온다. */
type GeneratedId = ColumnType<string, string | number | bigint | undefined, never>

/** 조직 데이터. `Tenant.run` 이 주는 트랜잭션에서만 보인다. */
export type OrgDatabase = {
  projects: { org_id: string; slug: string; created_at: Time }
  sources: {
    org_id: string
    project: string
    slot: string
    locale: string
    version: number
    hash: string
    content_type: string
    size: number
    created_at: Time
    seq: GeneratedId
  }
  template_versions: {
    org_id: string
    project: string
    name: string
    version: number
    hash: string
    created_at: Time
    token_id: string | null
  }
  assets: { org_id: string; project: string; hash: string; content_type: string; size: number; created_at: Time }
  fonts: { org_id: string; name: string; weight: number; style: string; hash: string }
  project_configs: { org_id: string; project: string; version: number; json: string; created_at: Time; token_id: string | null }
  outputs: {
    org_id: string
    project: string
    id: string
    key_json: string
    status: string
    fingerprint: string
    files_json: string
    files_fingerprint: string | null
    notes_json: string
    error: string | null
    expanded_json: string
    updated_at: Time
  }
  jobs: {
    id: GeneratedId
    org_id: string
    project: string
    output_id: string
    fingerprint: string
    status: 'queued' | 'running' | 'done' | 'failed' | 'superseded'
    error: string | null
    attempts: Generated<number>
    created_at: Time
    started_at: NullableTime
    finished_at: NullableTime
  }
  tokens: {
    id: string
    org_id: string
    name: string
    scope: 'read' | 'push' | 'admin'
    project: string | null
    hash: string
    created_at: Time
    revoked_at: NullableTime
    last_used_at: NullableTime
  }
  custom_presets: { org_id: string; name: string; version: number; json: string; updated_at: Time }
}

/** 조직과 상관없는 테이블. 풀에서 바로 쓴다. 조직 테이블은 여기 없어, 감싸지 않은 질의가 타입 검사에서 걸린다. */
export type ServerDatabase = {
  sessions: { id_hash: string; created_at: Time; expires_at: Time }
  meta: { key: string; value: string }
  sqlite_import: { id: Generated<boolean>; files: string; digest: string; tables: ColumnType<unknown, string>; imported_at: Time }
}
