import { formatConfigCheck } from '@sillplate/config'
import { getDbMode, MigrationError, MigrationPendingError } from '@sillplate/db'
import type { DbMode } from '@sillplate/db'
import { check, ConfigError, loadDatabaseConfig, schema } from './config.ts'
import type { DatabaseConfig } from './config.ts'
import { serveUntilSignal } from './main.ts'
import { openPg, openPgForMigration } from './pg/client.ts'
import type { Pg } from './pg/client.ts'
import { migrate, migrationStatus } from './pg/migrate.ts'

type Env = Record<string, string | undefined>
export type CliIo = { out(line: string): void; err(line: string): void }

const USAGE = `사용법: mintage-server [명령]
  serve           서버를 시작합니다(기본)
  migrate         DB 마이그레이션을 적용합니다
  migrate status  DB 모드와 남은 마이그레이션을 표시합니다
  config check    설정을 검사하고 최종 값을 표시합니다`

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
    const { applied, pending, ahead, servicePending } = await migrationStatus(pg)
    io.out(`DB 모드: ${describeMode(await getDbMode(pg.pool))}`)
    io.out(`core 적용: ${applied.length}건, 남음: ${pending.length}건`)
    io.out(`서비스 남음: ${servicePending ?? 0}건`)
    if (ahead.length > 0) io.out(`이 버전에 없는 core 마이그레이션: ${ahead.map((m) => m.name).join(', ')}`)
    return 0
  })
}

/** 종료 코드: 성공 0, 설정이나 DB 오류 1, 사용법 오류 2. */
export async function runCli(args: string[], env: Env, io: CliIo): Promise<number> {
  const command = args.join(' ') || 'serve'
  const warn = (message: string) => io.err(`경고: ${message}`)
  try {
    switch (command) {
      case 'serve':
        await serveUntilSignal(env)
        return 0
      case 'migrate':
        await withPg(openPgForMigration(loadDatabaseConfig(env, warn)), (pg) => migrate(pg, io.out))
        return 0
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
    // 앞의 셋은 고치는 방법을 담고 있고 비밀값은 담지 않는다.
    const known = e instanceof ConfigError || e instanceof MigrationError || e instanceof MigrationPendingError
    io.err(known ? e.message : `오류: ${e instanceof Error ? e.message : String(e)}`)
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
