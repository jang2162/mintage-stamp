import { createHash } from 'node:crypto'

/**
 * 값의 종류. 두 DB 의 값을 같은 글자로 바꿔 비교한다.
 * `bigint` 는 PostgreSQL 에서 글자로 오는 것만 다르다.
 */
export type Kind = 'text' | 'integer' | 'bigint' | 'time' | 'uuid'

export type TableSpec = {
  name: string
  /** 조직 데이터면 넣을 때 org_id 를 붙인다. */
  tenant: boolean
  columns: Record<string, Kind>
  nullable: string[]
  /** 줄을 세우는 열. 두 DB 가 같은 순서로 내야 해시가 맞는다. */
  order: string[]
  /** SQLite 에서 읽는 식이 열 이름과 다를 때. */
  from?: Record<string, string>
}

const table = (
  name: string,
  columns: Record<string, Kind>,
  order: string[],
  extra: Partial<Pick<TableSpec, 'nullable' | 'tenant' | 'from'>> = {},
): TableSpec => ({ name, columns, order, nullable: [], tenant: true, ...extra })

/** 넣는 순서다. 부모가 먼저다. */
export const TABLES: TableSpec[] = [
  table('projects', { slug: 'text', created_at: 'time' }, ['slug']),
  table(
    'sources',
    {
      project: 'text',
      slot: 'text',
      locale: 'text',
      version: 'integer',
      hash: 'text',
      content_type: 'text',
      size: 'integer',
      created_at: 'time',
      seq: 'bigint',
    },
    // 넣은 순서까지 같은지 본다. 같은 시각에 올린 판의 순서를 이것이 정한다.
    ['seq'],
    { from: { seq: 'rowid' } },
  ),
  table(
    'template_versions',
    { project: 'text', name: 'text', version: 'integer', hash: 'text', created_at: 'time', token_id: 'uuid' },
    ['project', 'name', 'version'],
    { nullable: ['token_id'] },
  ),
  table('assets', { project: 'text', hash: 'text', content_type: 'text', size: 'integer', created_at: 'time' }, ['project', 'hash']),
  table('fonts', { name: 'text', weight: 'integer', style: 'text', hash: 'text' }, ['name', 'weight', 'style']),
  table(
    'project_configs',
    { project: 'text', version: 'integer', json: 'text', created_at: 'time', token_id: 'uuid' },
    ['project', 'version'],
    { nullable: ['token_id'] },
  ),
  table(
    'outputs',
    {
      project: 'text',
      id: 'text',
      key_json: 'text',
      status: 'text',
      fingerprint: 'text',
      files_json: 'text',
      files_fingerprint: 'text',
      notes_json: 'text',
      error: 'text',
      expanded_json: 'text',
      updated_at: 'time',
    },
    ['project', 'id'],
    { nullable: ['files_fingerprint', 'error'] },
  ),
  table(
    'jobs',
    {
      id: 'bigint',
      project: 'text',
      output_id: 'text',
      fingerprint: 'text',
      status: 'text',
      error: 'text',
      attempts: 'integer',
      created_at: 'time',
      started_at: 'time',
      finished_at: 'time',
    },
    ['id'],
    { nullable: ['error', 'started_at', 'finished_at'] },
  ),
  table(
    'tokens',
    {
      id: 'uuid',
      name: 'text',
      scope: 'text',
      project: 'text',
      hash: 'text',
      created_at: 'time',
      revoked_at: 'time',
      last_used_at: 'time',
    },
    // uuid 의 순서는 두 DB 에서 같다(소문자 16진수의 바이트 순서).
    ['id'],
    { nullable: ['project', 'revoked_at', 'last_used_at'] },
  ),
  table('custom_presets', { name: 'text', version: 'integer', json: 'text', updated_at: 'time' }, ['name']),
  table('sessions', { id_hash: 'text', created_at: 'time', expires_at: 'time' }, ['id_hash'], { tenant: false }),
  table('meta', { key: 'text', value: 'text' }, ['key'], { tenant: false }),
]

export type Row = Record<string, unknown>
export type TableDigest = { table: string; rows: number; sha256: string }

/** 값을 비교할 글자로 바꾼다. NULL 과 빈 글자를 가른다. */
function canonical(value: unknown, kind: Kind): string | null {
  if (value === null || value === undefined) return null
  if (kind === 'time') return (value instanceof Date ? value : new Date(String(value))).toISOString()
  return String(value)
}

/** 줄을 차례로 받아 줄 수와 해시를 낸다. 열의 순서는 `columns` 의 순서다. */
export class Digester {
  readonly #spec: TableSpec
  readonly #hash = createHash('sha256')
  #rows = 0

  constructor(spec: TableSpec) {
    this.#spec = spec
  }

  add(row: Row): void {
    // JSON 배열이라 값의 경계가 섞이지 않는다.
    const values = Object.entries(this.#spec.columns).map(([column, kind]) => canonical(row[column], kind))
    this.#hash.update(`${JSON.stringify(values)}\n`)
    this.#rows++
  }

  result(): TableDigest {
    return { table: this.#spec.name, rows: this.#rows, sha256: this.#hash.digest('hex') }
  }
}

/** 조직 데이터 전체의 해시. 세션과 서버의 상태 값은 뺀다. */
export function overallDigest(digests: TableDigest[]): string {
  const tenant = new Set(TABLES.filter((t) => t.tenant).map((t) => t.name))
  const lines = digests.filter((d) => tenant.has(d.table)).map((d) => `${d.table} ${d.rows} ${d.sha256}\n`)
  return createHash('sha256').update(lines.join('')).digest('hex')
}
