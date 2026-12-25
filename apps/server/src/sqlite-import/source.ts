import { createHash } from 'node:crypto'
import { copyFileSync, createReadStream, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Digester, TABLES } from './tables.ts'
import type { Kind, Row, TableDigest, TableSpec } from './tables.ts'

const FILE = 'mintage.sqlite'
/** `-wal` 에는 강제로 꺼진 서버의 마지막 저장이 남아 있다. `-shm` 은 열 때 다시 만들어진다. */
const SUFFIXES = ['', '-wal', '-journal']
const SCHEMA_VERSION = 1
/** 한 테이블에서 보여 줄 문제의 수. */
const MAX_SHOWN = 5

export const sourcePath = (dataDir: string): string => join(dataDir, FILE)
export const hasSource = (dataDir: string): boolean => existsSync(sourcePath(dataDir))

/** 원본 파일들의 바이트 해시. 옮기는 동안 누가 고쳤는지 보는 데 쓴다. */
export async function hashSourceFiles(dataDir: string): Promise<string> {
  const total = createHash('sha256')
  for (const suffix of SUFFIXES) {
    const path = sourcePath(dataDir) + suffix
    if (!existsSync(path)) continue
    const hash = createHash('sha256')
    for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer)
    total.update(`${suffix} ${hash.digest('hex')}\n`)
  }
  return total.digest('hex')
}

const quote = (name: string): string => `"${name}"`

type ColumnInfo = { name: string; type: string; notnull: number; pk: number }

function describeSchema(db: DatabaseSync): Map<string, Map<string, string>> {
  const tables = db.prepare(`SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\'`).all() as {
    name: string
  }[]
  return new Map(
    tables.map(({ name }) => {
      const columns = db.prepare(`PRAGMA table_info(${quote(name)})`).all() as ColumnInfo[]
      return [name, new Map(columns.map((c) => [c.name, `${c.type} notnull=${c.notnull} pk=${c.pk}`]))]
    }),
  )
}

/** 0.1.0 이 만드는 스키마와 다른 점. 0.1.0 전에 만든 개발용 DB 도 판 번호가 같아서 열까지 비교한다. */
function schemaProblems(db: DatabaseSync): string[] {
  const { user_version: version } = db.prepare('PRAGMA user_version').get() as { user_version: number }
  if (version !== SCHEMA_VERSION) return [`스키마 버전이 ${version}입니다. 0.1.0의 버전은 ${SCHEMA_VERSION}입니다.`]
  const reference = new DatabaseSync(':memory:')
  reference.exec(readFileSync(new URL('./schema-0.1.0.sql', import.meta.url), 'utf8'))
  const expected = describeSchema(reference)
  reference.close()
  const actual = describeSchema(db)
  const problems: string[] = []
  for (const [table, columns] of expected) {
    const found = actual.get(table)
    if (!found) {
      problems.push(`${table} 테이블이 없습니다.`)
      continue
    }
    for (const [column, shape] of columns) {
      if (!found.has(column)) problems.push(`${table}.${column} 열이 없습니다.`)
      else if (found.get(column) !== shape) problems.push(`${table}.${column} 열의 형식이 다릅니다(${found.get(column)}).`)
    }
    // 모르는 열을 두고 가면 그 내용이 말없이 사라진다.
    for (const column of found.keys()) if (!columns.has(column)) problems.push(`${table}.${column}은 0.1.0에 없는 열입니다.`)
  }
  for (const table of actual.keys()) if (!expected.has(table)) problems.push(`${table}은 0.1.0에 없는 테이블입니다.`)
  return problems
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/** PostgreSQL 이 같은 값으로 담을 수 없으면 까닭을 돌려준다. bytes 는 SQLite 가 가진 바이트 수다. */
function valueProblem(value: unknown, kind: Kind, bytes: number): string | null {
  if (kind === 'integer' || kind === 'bigint') {
    if (typeof value !== 'number' || !Number.isSafeInteger(value)) return '정수가 아닙니다'
    if (kind === 'integer' && Math.abs(value) > 0x7fffffff) return '너무 큰 수입니다'
    return null
  }
  if (typeof value !== 'string') return '글자가 아닙니다'
  // 읽을 때 깨진 글자가 바뀌었거나 NUL 에서 잘렸으면 길이가 다르다.
  if (Buffer.byteLength(value) !== bytes) return '글자가 깨졌습니다'
  if (value.includes('\0')) return 'NUL 문자가 있습니다'
  if (kind === 'uuid' && !UUID.test(value)) return 'UUID가 아닙니다'
  if (kind === 'time') {
    const time = new Date(value)
    if (Number.isNaN(time.getTime()) || time.toISOString() !== value) return '시각의 형식이 다릅니다'
  }
  return null
}

const expression = (spec: TableSpec, column: string): string => spec.from?.[column] ?? quote(column)
const orderBy = (spec: TableSpec): string => spec.order.map((c) => expression(spec, c)).join(', ')

export type SourceCheck = {
  problems: string[]
  digests: TableDigest[]
  /** DB 가 가리키는 파일의 해시. */ blobs: string[]
  /** 그 가운데 옛 `blobs/` 에 없는 것. 옮기기 전부터 없던 것이다. */ missingBlobs: string[]
}

/** 0.1.0 의 SQLite. 원본이 아니라 임시 폴더에 복사한 사본을 연다. */
export class SqliteSource {
  readonly #db: DatabaseSync
  readonly #dir: string
  /** 복사한 원본 파일들의 해시. */
  readonly files: string

  private constructor(db: DatabaseSync, dir: string, files: string) {
    this.#db = db
    this.#dir = dir
    this.files = files
  }

  /** 원본은 읽기만 한다. 복사하는 동안 원본이 바뀌었으면 던진다. */
  static async open(dataDir: string): Promise<SqliteSource> {
    const dir = mkdtempSync(join(tmpdir(), 'mintage-sqlite-'))
    try {
      const files = await hashSourceFiles(dataDir)
      for (const suffix of SUFFIXES) {
        const from = sourcePath(dataDir) + suffix
        if (existsSync(from)) copyFileSync(from, join(dir, FILE + suffix))
      }
      if ((await hashSourceFiles(dir)) !== files || (await hashSourceFiles(dataDir)) !== files) {
        throw new Error('파일을 읽는 동안 내용이 변경됐습니다. 이전 서버를 중지하고 다시 시도하세요.')
      }
      return new SqliteSource(new DatabaseSync(join(dir, FILE)), dir, files)
    } catch (e) {
      rmSync(dir, { recursive: true, force: true })
      throw e
    }
  }

  close(): void {
    this.#db.close()
    rmSync(this.#dir, { recursive: true, force: true })
  }

  rows(spec: TableSpec): IterableIterator<Row> {
    const columns = Object.keys(spec.columns).map((c) => `${expression(spec, c)} AS ${quote(c)}`)
    return this.#db
      .prepare(`SELECT ${columns.join(', ')} FROM ${quote(spec.name)} ORDER BY ${orderBy(spec)}`)
      .iterate() as unknown as IterableIterator<Row>
  }

  /** 마지막으로 쓴 번호. 지운 작업의 번호를 다시 쓰지 않게 한다. */
  sequence(table: 'jobs' | 'sources'): number {
    const query = table === 'jobs' ? `SELECT seq AS n FROM sqlite_sequence WHERE name = 'jobs'` : 'SELECT MAX(rowid) AS n FROM sources'
    return (this.#db.prepare(query).get() as { n: number | null } | undefined)?.n ?? 0
  }

  digests(): TableDigest[] {
    return TABLES.map((spec) => {
      const digester = new Digester(spec)
      for (const row of this.rows(spec)) digester.add(row)
      return digester.result()
    })
  }

  /** 옮길 수 있는지 모두 살핀다. `problems` 가 하나라도 있으면 옮기지 않는다. */
  check(dataDir: string): SourceCheck {
    const problems = this.#integrityProblems()
    if (problems.length === 0) problems.push(...schemaProblems(this.#db))
    // 스키마가 다르면 아래 질의가 틀린 오류를 낸다.
    if (problems.length > 0) return { problems, digests: [], blobs: [], missingBlobs: [] }
    problems.push(...this.#referenceProblems(), ...TABLES.flatMap((spec) => this.#valueProblems(spec)))
    if (problems.length > 0) return { problems, digests: [], blobs: [], missingBlobs: [] }
    const blobs = this.#blobs()
    const missingBlobs = blobs.filter((h) => !existsSync(join(dataDir, 'blobs/sha256', h.slice(0, 2), h.slice(2, 4), h)))
    return { problems, digests: this.digests(), blobs, missingBlobs }
  }

  #integrityProblems(): string[] {
    try {
      const rows = this.#db.prepare('PRAGMA integrity_check(5)').all() as { integrity_check: string }[]
      return rows
        .map((r) => r.integrity_check)
        .filter((m) => m !== 'ok')
        .map((m) => `파일이 손상됐습니다: ${m}`)
    } catch (e) {
      return [`파일이 손상됐습니다: ${e instanceof Error ? e.message : String(e)}`]
    }
  }

  #referenceProblems(): string[] {
    const broken = this.#db.prepare('PRAGMA foreign_key_check').all() as { table: string }[]
    // jobs 에는 외래 키가 없었다. PostgreSQL 에는 있다.
    const orphans = this.#db.prepare('SELECT id FROM jobs WHERE project NOT IN (SELECT slug FROM projects) ORDER BY id').all() as {
      id: number
    }[]
    return [
      ...[...new Set(broken.map((b) => b.table))].map((t) => `${t}에 없는 프로젝트를 가리키는 행이 있습니다.`),
      ...(orphans.length > 0 ? [`jobs에 없는 프로젝트를 가리키는 행이 ${orphans.length}개 있습니다(id ${orphans[0]!.id}).`] : []),
    ]
  }

  #valueProblems(spec: TableSpec): string[] {
    const columns = Object.entries(spec.columns)
    const fields = columns.flatMap(([c], i) => {
      const e = expression(spec, c)
      return [`${e} AS v${i}`, `length(CAST(${e} AS BLOB)) AS b${i}`]
    })
    const problems: string[] = []
    let row = 0
    try {
      const statement = this.#db.prepare(`SELECT ${fields.join(', ')} FROM ${quote(spec.name)} ORDER BY ${orderBy(spec)}`)
      for (const r of statement.iterate() as unknown as IterableIterator<Row>) {
        row++
        for (const [i, [column, kind]] of columns.entries()) {
          const value = r[`v${i}`]
          const problem =
            value === null ? (spec.nullable.includes(column) ? null : '값이 없습니다') : valueProblem(value, kind, r[`b${i}`] as number)
          if (problem) problems.push(`${spec.name}.${column}(${row}번째 행): ${problem}.`)
        }
      }
    } catch (e) {
      problems.push(`${spec.name}(${row + 1}번째 행): ${e instanceof Error ? e.message : String(e)}`)
    }
    const more = problems.length - MAX_SHOWN
    return more > 0 ? [...problems.slice(0, MAX_SHOWN), `${spec.name}에 문제가 ${more}개 더 있습니다.`] : problems
  }

  /** DB 가 가리키는 파일의 해시. */
  #blobs(): string[] {
    const hashes = this.#db
      .prepare(
        `SELECT hash FROM sources UNION SELECT hash FROM template_versions UNION SELECT hash FROM assets UNION SELECT hash FROM fonts
         UNION SELECT json_extract(f.value, '$.hash') FROM outputs o, json_each(o.files_json) f`,
      )
      .all() as { hash: string }[]
    return hashes.map((r) => r.hash)
  }
}
