import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_ORG_ID } from '@sillplate/config'
import { getDbMode, withSystem } from '@sillplate/db'
import { sql } from 'kysely'
import type { Transaction } from 'kysely'
import type { Pg } from '../pg/client.ts'
import { KEY_PREFIX } from '../repo/previous-admin-token.ts'
import { SqliteImportError } from './error.ts'
import { missingIn, relocateBlobs } from './relocate-blobs.ts'
import type { RelocateIo } from './relocate-blobs.ts'
import { hashSourceFiles, hasSource, sourcePath, SqliteSource } from './source.ts'
import { Digester, overallDigest, TABLES } from './tables.ts'
import type { Row, TableDigest, TableSpec } from './tables.ts'

/** 0.1.0 의 SQLite 를 PostgreSQL 로 옮긴다. 1.0.0 에서 이 폴더째 지운다. */

const MARKER = 'sqlite-import.json'
const BATCH = 500

/**
 * - `none`: 옮길 SQLite 가 없다
 * - `pending`: 아직 옮기지 않았다
 * - `done`: 옮겼고 그 뒤로 SQLite 가 그대로다
 * - `changed`: 옮긴 뒤에 이전 서버가 SQLite 를 고쳤다
 * - `lost`: 이 폴더의 SQLite 를 옮긴 적이 있는데 이 DB 에는 기록이 없다(DB 를 잃었거나 다른 DB 를 가리킨다)
 */
export type ImportState = 'none' | 'pending' | 'done' | 'changed' | 'lost'

type ImportRecord = { files: string; digest: string }

async function readRecord(pg: Pg): Promise<ImportRecord | undefined> {
  const { rows } = await pg.pool.query<{ ready: boolean }>(`SELECT to_regclass('public.sqlite_import') IS NOT NULL AS ready`)
  if (!rows[0]?.ready) return undefined
  return pg.db.selectFrom('sqlite_import').select(['files', 'digest']).executeTakeFirst()
}

export async function importState(pg: Pg, dataDir: string): Promise<ImportState> {
  if (!hasSource(dataDir)) return 'none'
  const record = await readRecord(pg)
  if (!record) return existsSync(join(dataDir, MARKER)) ? 'lost' : 'pending'
  if ((await hashSourceFiles(dataDir)) === record.files) return 'done'
  // 도구로 열어 보기만 해도 바이트는 달라질 수 있다. 그때는 내용을 비교한다.
  const source = await SqliteSource.open(dataDir)
  try {
    const { problems, digests } = source.check(dataDir)
    return problems.length === 0 && overallDigest(digests) === record.digest ? 'done' : 'changed'
  } finally {
    source.close()
  }
}

/** `changed` 와 `lost` 면 할 일을 담아 던진다. 이대로 뜨면 옛 자료나 빈 자료를 지금 것으로 보이게 된다. */
export function assertUsable(state: ImportState, dataDir: string): void {
  const start = `PostgreSQL을 백업(pg_dump)한 뒤 비우고, ${join(dataDir, MARKER)}을 삭제하고 migrate를 다시 실행하세요.`
  if (state === 'changed') {
    throw new SqliteImportError(
      `${sourcePath(dataDir)}이 PostgreSQL로 가져온 뒤에 변경됐습니다. 이전 버전의 서버가 데이터를 저장한 것입니다.\n` +
        `이 SQLite의 데이터를 쓰려면: ${start}\n` +
        'PostgreSQL의 데이터를 쓰려면: SQLite 파일을 다른 폴더로 이동하세요.',
    )
  }
  if (state === 'lost') {
    throw new SqliteImportError(
      `이 폴더의 SQLite는 이미 가져온 적이 있는데 연결한 PostgreSQL에는 그 기록이 없습니다. DB 주소와 볼륨을 확인하고, 데이터를 잃었으면 백업을 복원하세요.\n` +
        `SQLite의 이전 데이터로 다시 시작하려면: ${start}`,
    )
  }
}

async function insertRows(trx: Transaction<any>, spec: TableSpec, rows: Iterable<Row>): Promise<void> {
  let batch: Row[] = []
  const flush = async () => {
    if (batch.length > 0) await trx.insertInto(spec.name).values(batch).execute()
    batch = []
  }
  for (const row of rows) {
    batch.push(spec.tenant ? { org_id: DEFAULT_ORG_ID, ...row } : { ...row })
    if (batch.length === BATCH) await flush()
  }
  await flush()
}

async function digestTable(trx: Transaction<any>, spec: TableSpec): Promise<TableDigest> {
  const digester = new Digester(spec)
  const columns = sql.join(Object.keys(spec.columns).map((c) => sql.ref(c)))
  const order = sql.join(spec.order.map((c) => sql.ref(c)))
  // 조직 데이터는 기본 조직의 것만 센다. 관리자 토큰을 옮긴 줄은 `migrate` 가 가져온 뒤에 더한 것이라 SQLite 에 없다.
  const added = spec.name === 'meta' ? sql`WHERE NOT starts_with(key, ${KEY_PREFIX})` : sql``
  const where = spec.tenant ? sql`WHERE org_id = ${DEFAULT_ORG_ID}` : added
  await sql`DECLARE import_rows NO SCROLL CURSOR FOR SELECT ${columns} FROM ${sql.table(spec.name)} ${where} ORDER BY ${order}`.execute(trx)
  for (;;) {
    const { rows } = await sql<Row>`FETCH ${sql.lit(BATCH)} FROM import_rows`.execute(trx)
    for (const row of rows) digester.add(row)
    if (rows.length < BATCH) break
  }
  await sql`CLOSE import_rows`.execute(trx)
  return digester.result()
}

async function digestPg(trx: Transaction<any>): Promise<TableDigest[]> {
  const digests: TableDigest[] = []
  for (const spec of TABLES) digests.push(await digestTable(trx, spec))
  return digests
}

export type Comparison = { table: string; sqlite: TableDigest; postgres: TableDigest; same: boolean }

function compare(sqlite: TableDigest[], postgres: TableDigest[]): Comparison[] {
  return sqlite.map((a, i) => {
    const b = postgres[i]!
    return { table: a.table, sqlite: a, postgres: b, same: a.rows === b.rows && a.sha256 === b.sha256 }
  })
}

export function formatComparison(rows: Comparison[]): string[] {
  return rows.map(({ table, sqlite, postgres, same }) => {
    const mark = same ? '일치' : `다름  PostgreSQL ${postgres.rows}행 ${postgres.sha256.slice(0, 16)}`
    return `${table.padEnd(18)}${String(sqlite.rows).padStart(7)}행  ${sqlite.sha256.slice(0, 16)}  ${mark}`
  })
}

async function modeOf(pg: Pg) {
  const mode = await getDbMode(pg.pool)
  if (!mode) throw new SqliteImportError('DB 마이그레이션이 적용되지 않았습니다. migrate를 먼저 실행하세요.')
  return mode
}

/** 지금의 SQLite 와 PostgreSQL 을 테이블마다 비교한다. 서버가 뜬 뒤에는 다른 것이 정상이다. */
export async function compareWithSource(pg: Pg, dataDir: string): Promise<Comparison[]> {
  if (!hasSource(dataDir)) throw new SqliteImportError(`${sourcePath(dataDir)}이 없습니다.`)
  const mode = await modeOf(pg)
  const source = await SqliteSource.open(dataDir)
  try {
    const { problems, digests } = source.check(dataDir)
    if (problems.length > 0)
      throw new SqliteImportError(['SQLite에 문제가 있어 비교하지 않았습니다.', ...problems.map((p) => `- ${p}`)].join('\n'))
    return compare(digests, await withSystem(pg.db, digestPg, mode))
  } finally {
    source.close()
  }
}

export type ImportHooks = {
  /** 시험용. 하드 링크가 안 되는 디스크를 흉내 낸다. */
  relocate?: RelocateIo
  /** 시험용. 넣은 뒤 비교하기 전에 부른다. */
  beforeCompare?: (trx: Transaction<any>) => Promise<void>
}

/**
 * SQLite 를 옮긴다. 원본은 읽기만 한다.
 *
 * 먼저 모두 살피고, 한 트랜잭션에서 넣고 다시 읽어 비교하고 기록한다. 하나라도 다르면 되돌려 PostgreSQL 은 빈 채로 남는다.
 * 조직을 가로지르는 시스템 작업(withSystem)이다. 세션처럼 조직이 없는 테이블까지 한 트랜잭션에 담기 위해서다.
 */
export async function importSqlite(pg: Pg, dataDir: string, log: (line: string) => void, hooks: ImportHooks = {}): Promise<void> {
  const mode = await modeOf(pg)
  log(`SQLite 데이터를 가져옵니다: ${sourcePath(dataDir)}`)
  const source = await SqliteSource.open(dataDir)
  try {
    const { problems, digests, blobs, missingBlobs } = source.check(dataDir)
    if (problems.length > 0) {
      throw new SqliteImportError(
        [
          'SQLite 데이터를 가져오지 않았습니다. 아래 문제를 해결하고 다시 실행하세요. PostgreSQL에는 아무것도 저장하지 않았습니다.',
          ...problems.map((p) => `- ${p}`),
        ].join('\n'),
      )
    }
    if (missingBlobs.length > 0) {
      log(`경고: SQLite가 가리키는 파일 ${missingBlobs.length}개가 blobs 폴더에 없습니다. 가져오기 전부터 없던 파일입니다.`)
      for (const hash of missingBlobs.slice(0, 10)) log(`  ${hash}`)
    }
    // DB 보다 먼저 잇는다. 도중에 멈추면 남는 것은 새 폴더의 파일뿐이고, 다시 실행하면 이어서 한다.
    const moved = relocateBlobs(dataDir, DEFAULT_ORG_ID, hooks.relocate)
    const lost = missingIn(dataDir, DEFAULT_ORG_ID, blobs).filter((hash) => !missingBlobs.includes(hash))
    if (lost.length > 0) {
      throw new SqliteImportError(
        `SQLite 데이터를 가져오지 않았습니다. 새 폴더에 없는 파일이 ${lost.length}개 있습니다: ${lost.slice(0, 10).join(', ')}. 다시 실행하세요. PostgreSQL에는 아무것도 저장하지 않았습니다.`,
      )
    }
    log(`파일: 연결 ${moved.linked}개, 복사 ${moved.copied}개, 이미 있음 ${moved.existing}개`)
    await withSystem(
      pg.db,
      async (trx: Transaction<any>) => {
        for (const spec of TABLES) {
          const { rows } = await sql`SELECT 1 FROM ${sql.table(spec.name)} LIMIT 1`.execute(trx)
          if (rows.length > 0) {
            throw new SqliteImportError(
              `SQLite 데이터를 가져오지 않았습니다. PostgreSQL의 ${spec.name}에 이미 데이터가 있습니다. 빈 DB를 연결하거나, PostgreSQL의 데이터를 쓰려면 SQLite 파일을 다른 폴더로 이동하세요.`,
            )
          }
        }
        for (const spec of TABLES) await insertRows(trx, spec, source.rows(spec))
        for (const [table, column] of [
          ['jobs', 'id'],
          ['sources', 'seq'],
        ] as const) {
          const last = source.sequence(table)
          if (last > 0) await sql`SELECT setval(pg_get_serial_sequence(${`public.${table}`}, ${column}), ${last})`.execute(trx)
        }
        await hooks.beforeCompare?.(trx)

        const result = compare(digests, await digestPg(trx))
        for (const line of formatComparison(result)) log(line)
        const different = result.filter((r) => !r.same).map((r) => r.table)
        if (different.length > 0) {
          throw new SqliteImportError(
            `SQLite 데이터를 가져오지 못했습니다. 가져온 내용이 원본과 다릅니다: ${different.join(', ')}. PostgreSQL에는 아무것도 저장하지 않았습니다.`,
          )
        }
        if ((await hashSourceFiles(dataDir)) !== source.files) {
          throw new SqliteImportError(
            'SQLite 데이터를 가져오지 못했습니다. 가져오는 동안 원본이 변경됐습니다. 이전 서버를 중지하고 다시 실행하세요.',
          )
        }
        await trx
          .insertInto('sqlite_import')
          .values({ files: source.files, digest: overallDigest(digests), tables: JSON.stringify(digests), imported_at: new Date() })
          .execute()
      },
      mode,
    )
    writeMarker(dataDir)
    log('SQLite 데이터를 모두 가져왔습니다. 원본 파일은 그대로 있습니다.')
  } finally {
    source.close()
  }
}

/** DB 를 잃은 뒤 옛 SQLite 를 지금 자료인 듯 다시 옮기지 않게, 옮겼다는 표시를 폴더에도 남긴다. */
function writeMarker(dataDir: string): void {
  const text = { note: 'mintage.sqlite was imported into PostgreSQL. Do not delete this file.', importedAt: new Date().toISOString() }
  writeFileSync(join(dataDir, MARKER), `${JSON.stringify(text, null, 2)}\n`)
}

/** `migrate` 가 스키마를 적용한 뒤 부른다. 옮길 것이 없으면 아무것도 하지 않는다. 이 서버의 데이터가 SQLite 에서 왔으면 true. */
export async function importIfNeeded(pg: Pg, dataDir: string, log: (line: string) => void): Promise<boolean> {
  const state = await importState(pg, dataDir)
  assertUsable(state, dataDir)
  if (state === 'pending') await importSqlite(pg, dataDir, log)
  // 커밋한 뒤 표시를 남기기 전에 꺼졌으면 여기서 남긴다.
  if (state === 'done' && !existsSync(join(dataDir, MARKER))) writeMarker(dataDir)
  return state !== 'none'
}
