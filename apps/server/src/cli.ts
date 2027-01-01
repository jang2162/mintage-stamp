import { authUsage, parseAuthCommand, runAuthCommand } from '@sillplate/auth'
import type { AuthCliIo, AuthCommand } from '@sillplate/auth'
import { DEFAULT_ORG_ID, formatConfigCheck } from '@sillplate/config'
import { getDbMode, MigrationError, MigrationPendingError } from '@sillplate/db'
import type { DbMode } from '@sillplate/db'
import { check, ConfigError, loadConfig, loadDatabaseConfig, schema } from './config.ts'
import type { DatabaseConfig } from './config.ts'
import { prepareDataDir } from './data-dir.ts'
import { createLogin } from './login.ts'
import { serveUntilSignal } from './main.ts'
import { openPg, openPgForMigration } from './pg/client.ts'
import type { Pg } from './pg/client.ts'
import { assertMigrated, grantAppLogin, migrate, migrationStatus } from './pg/migrate.ts'
import { compareWithSource, formatComparison, importState } from './sqlite-import/import.ts'
import { SqliteImportError } from './sqlite-import/error.ts'
import { corruptIn, missingIn } from './sqlite-import/relocate-blobs.ts'
import type { ImportState } from './sqlite-import/import.ts'
import { hasSource, sourcePath, SqliteSource } from './sqlite-import/source.ts'

type Env = Record<string, string | undefined>
export type CliIo = AuthCliIo

const USAGE = `사용법: mintage-server [명령]
  serve           서버를 시작합니다(기본)
  migrate         DB 마이그레이션을 적용합니다
  migrate status  DB 모드와 남은 마이그레이션을 표시합니다
  grant-app-login <로그인>
                  서버 전용 DB 로그인에 필요한 권한을 부여합니다. migrate와 같은 DB 계정으로 실행합니다
${authUsage.join('\n')}
  config check    설정을 검사하고 최종 값을 표시합니다
  sqlite check    0.1.0의 SQLite 데이터를 가져올 수 있는지 검사합니다(저장하지 않음)
  sqlite compare  SQLite와 PostgreSQL의 데이터를 비교합니다(가져온 직후에만 일치)
                  --blobs를 붙이면 파일의 내용까지 검사합니다`

const IMPORT_STATE: Record<ImportState, string> = {
  none: '가져올 데이터 없음',
  pending: '가져오기 전',
  done: '가져옴',
  changed: '가져온 뒤 SQLite가 변경됨',
  lost: '가져온 적이 있지만 이 DB에 기록 없음',
}

const describeMode = (mode: DbMode | null): string => mode ?? '미정(마이그레이션 전)'

async function withPg<T>(pg: Pg, work: (pg: Pg) => Promise<T>): Promise<T> {
  try {
    return await work(pg)
  } finally {
    await pg.close()
  }
}

async function configCheck(env: Env, io: CliIo): Promise<number> {
  const result = check(env, { database: true })
  const { text, exitCode } = formatConfigCheck(result, schema)
  for (const line of text.trimEnd().split('\n')) (exitCode === 0 ? io.out : io.err)(line)
  if (result.ok) {
    const config = result.values as unknown as DatabaseConfig
    // 연결이 안 돼도 설정이 틀린 것은 아니다.
    const mode = await withPg(openPg(config), async ({ pool }) => describeMode(await getDbMode(pool))).catch(
      () => '확인 불가(DB 연결 실패)',
    )
    io.out(`DB 모드: ${mode}`)
  }
  return exitCode
}

async function status(config: DatabaseConfig, io: CliIo): Promise<number> {
  return withPg(openPg(config), async (pg) => {
    const { applied, pending, ahead, servicePending } = await migrationStatus(pg, config.dataDir)
    io.out(`DB 모드: ${describeMode(await getDbMode(pg.pool))}`)
    io.out(`core 적용: ${applied.length}건, 남음: ${pending.length}건`)
    io.out(`서비스 남음: ${servicePending ?? 0}건`)
    io.out(`SQLite 데이터: ${IMPORT_STATE[await importState(pg, config.dataDir)]}`)
    if (ahead.length > 0) io.out(`이 버전에 없는 core 마이그레이션: ${ahead.map((m) => m.name).join(', ')}`)
    return 0
  })
}

/** 계정과 초기 설정을 다루는 명령. 서버가 떠 있어도, 처음 뜨기 전이어도 된다. */
async function accounts(command: AuthCommand, env: Env, io: CliIo): Promise<number> {
  const database = loadDatabaseConfig(env)
  return withPg(openPg(database), async (pg) => {
    await assertMigrated(pg, database.dataDir)
    return runAuthCommand(createLogin(loadConfig(env), pg), command, io)
  })
}

/** PostgreSQL 에 연결하지 않는다. 옮기기 전에 서버를 멈추지 않고도 미리 볼 수 있다. */
async function sqliteCheck(dataDir: string, io: CliIo): Promise<number> {
  if (!hasSource(dataDir)) {
    io.out(`${sourcePath(dataDir)}이 없습니다. 가져올 데이터가 없습니다.`)
    return 0
  }
  const source = await SqliteSource.open(dataDir)
  try {
    const { problems, digests, missingBlobs } = source.check(dataDir)
    for (const problem of problems) io.err(`- ${problem}`)
    if (problems.length > 0) {
      io.err(`가져올 수 없습니다. 문제 ${problems.length}개를 먼저 해결하세요.`)
      return 1
    }
    for (const d of digests) io.out(`${d.table.padEnd(18)}${String(d.rows).padStart(7)}행  ${d.sha256.slice(0, 16)}`)
    if (missingBlobs.length > 0) io.out(`경고: blobs 폴더에 없는 파일 ${missingBlobs.length}개: ${missingBlobs.slice(0, 10).join(', ')}`)
    io.out('가져올 수 있습니다.')
    return 0
  } finally {
    source.close()
  }
}

async function sqliteCompare(config: DatabaseConfig, io: CliIo, opts: { blobs: boolean }): Promise<number> {
  const rows = await withPg(openPg(config), (pg) => compareWithSource(pg, config.dataDir))
  for (const line of formatComparison(rows)) io.out(line)
  const different = rows.filter((r) => !r.same).length
  io.out(different === 0 ? '모두 일치합니다.' : `${different}개 테이블이 다릅니다. 서버를 시작한 뒤라면 정상입니다.`)
  return (opts.blobs ? await compareBlobs(config.dataDir, io) : true) && different === 0 ? 0 : 1
}

/** SQLite 가 가리키는 파일이 모두 새 폴더에 있고 내용이 이름과 같은지 본다. 옛 폴더에도 없던 것은 잃은 것이 아니다. */
async function compareBlobs(dataDir: string, io: CliIo): Promise<boolean> {
  const source = await SqliteSource.open(dataDir)
  try {
    const { blobs, missingBlobs } = source.check(dataDir)
    const lost = missingIn(dataDir, DEFAULT_ORG_ID, blobs).filter((h) => !missingBlobs.includes(h))
    const corrupt = corruptIn(dataDir, DEFAULT_ORG_ID, blobs)
    for (const hash of lost) io.err(`- 없음: ${hash}`)
    for (const hash of corrupt) io.err(`- 내용이 다름: ${hash}`)
    if (missingBlobs.length > 0) io.out(`경고: 가져오기 전부터 없던 파일 ${missingBlobs.length}개`)
    const bad = lost.length + corrupt.length
    io.out(bad === 0 ? `파일 ${blobs.length - missingBlobs.length}개가 모두 일치합니다.` : `파일 ${bad}개에 문제가 있습니다.`)
    return bad === 0
  } finally {
    source.close()
  }
}

/** 종료 코드: 성공 0, 설정이나 DB 오류 1, 사용법 오류 2. */
export async function runCli(args: string[], env: Env, io: CliIo): Promise<number> {
  const command = args.join(' ') || 'serve'
  const warn = (message: string) => io.err(`경고: ${message}`)
  try {
    if (args[0] === 'grant-app-login' && args.length === 2) {
      const login = args[1]!
      await withPg(openPgForMigration(loadDatabaseConfig(env, warn)), (pg) => grantAppLogin(pg, login))
      io.out(`DB 로그인 ${login}에 권한을 부여했습니다.`)
      return 0
    }
    const account = parseAuthCommand(args)
    if (account) return await accounts(account, env, io)
    switch (command) {
      case 'serve':
        await serveUntilSignal(env)
        return 0
      case 'migrate': {
        const config = loadDatabaseConfig(env, warn)
        prepareDataDir(config.dataDir)
        await withPg(openPgForMigration(config), (pg) => migrate(pg, config.dataDir, io.out))
        return 0
      }
      case 'sqlite check':
        return await sqliteCheck(loadConfig(env, warn).dataDir, io)
      case 'sqlite compare':
        return await sqliteCompare(loadDatabaseConfig(env, warn), io, { blobs: false })
      case 'sqlite compare --blobs':
        return await sqliteCompare(loadDatabaseConfig(env, warn), io, { blobs: true })
      case 'migrate status':
        return await status(loadDatabaseConfig(env, warn), io)
      case 'config check':
        return await configCheck(env, io)
      case 'help':
      case '--help':
      case '-h':
        io.out(USAGE)
        return 0
      default:
        io.err(`알 수 없는 명령입니다: ${command}`)
        io.err(USAGE)
        return 2
    }
  } catch (e) {
    // 고치는 방법을 담고 있고 비밀값은 담지 않는 오류들이다.
    const known = [ConfigError, MigrationError, MigrationPendingError, SqliteImportError].some((type) => e instanceof type)
    io.err(known ? (e as Error).message : `오류: ${e instanceof Error ? e.message : String(e)}`)
    return 1
  }
}

if (import.meta.main) {
  // `--import` 로 이미 돈 모듈과 같은 인스턴스다.
  const { telemetry } = await import('./instrument.ts')
  const code = await runCli(process.argv.slice(2), process.env, { out: console.log, err: console.error })
  await telemetry.shutdown()
  process.exit(code)
}
