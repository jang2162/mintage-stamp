import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { serve } from '@hono/node-server'
import { createLogger } from '@sillplate/telemetry'
import { createApp } from './app.ts'
import { BlobStorage } from './blobs.ts'
import { ConfigError, loadConfig, loadDatabaseConfig } from './config.ts'
import { prepareDataDir } from './data-dir.ts'
import { openDb } from './db.ts'
import { createLogin } from './login.ts'
import { openPgForMigration } from './pg/client.ts'
import { migrate } from './pg/migrate.ts'
import { reconcileAll } from './reconcile.ts'
import { lockServer } from './server-lock.ts'
import { JobQueue, type JobQueueDeps } from './worker.ts'
import { log, useLogger } from './log.ts'

export type Running = { url: string; close: () => Promise<void> }

/**
 * 설정 → DB → 서버 잠금 → blob 저장소 → 작업 큐 → 전체 재조정 → HTTP → 설정 키 순으로 띄운다.
 * opts 는 테스트용이다 — port 는 빈 포트(0), generate 는 생성을 늦추거나 바꿔 끼울 때, print 는 설정 키를 받을 때. 운영은 설정만 따른다.
 */
export async function start(
  env: Record<string, string | undefined>,
  opts: { port?: number; generate?: JobQueueDeps['generate']; print?: (line: string) => void } = {},
): Promise<Running> {
  const database = loadDatabaseConfig(env, (message) => log.warn(`경고: ${message}`))
  const config = loadConfig(env)
  // 그냥 띄우면 화면을 열 때마다 500 이 난다.
  if (config.webDir && !existsSync(join(config.webDir, 'index.html'))) {
    throw new ConfigError([{ key: 'MINTAGE_WEB_DIR', message: `${config.webDir}에 index.html이 없습니다. pnpm build:web으로 빌드하세요.` }])
  }
  prepareDataDir(config.dataDir)
  if (database.MIGRATE_ON_START) {
    const pg = openPgForMigration(database)
    await migrate(pg, config.dataDir, log.info).finally(() => pg.close())
  }
  const db = await openDb(database)
  const lock = await lockServer(db.pg).catch(async (e) => {
    await db.close()
    throw e
  })
  const blobs = new BlobStorage(config.dataDir)
  const queue = new JobQueue({ db, blobs, concurrency: config.workers, generate: opts.generate, mayRun: () => lock.held })
  try {
    await queue.start()
    // 새 core 가 지문을 바꿨으면 여기서 다시 넣는다. 한 프로젝트가 실패해도 나머지와 기동은 계속 간다.
    for (const r of await reconcileAll(db, blobs)) {
      if ('error' in r) log.error(`[reconcile] ${r.project} 시작할 때 산출물을 다시 맞추지 못했습니다`, r.error)
      else if (r.result.queued > 0) log.info(`[reconcile] ${r.project}: 작업 ${r.result.queued}개를 추가했습니다`)
    }
    queue.kick()
  } catch (e) {
    await queue.stop()
    await lock.release()
    await db.close()
    throw e
  }

  const auth = createLogin(config, db.pg)
  const app = createApp({ config, db, blobs, queue, auth })
  const { server, port } = await new Promise<{ server: ReturnType<typeof serve>; port: number }>((resolve) => {
    const s = serve({ fetch: app.fetch, port: opts.port ?? config.port, hostname: config.host }, (info) =>
      resolve({ server: s, port: info.port }),
    )
  })
  log.info(`[server] ${port} 포트에서 시작했습니다 (${config.publicUrl})`)
  // 로거를 거치지 않는다. 키가 로그를 모으는 곳과 트레이스로 나가면 안 된다.
  await auth.announceSetup(opts.print ?? ((line) => void process.stdout.write(`${line}\n`)))

  return {
    url: `http://127.0.0.1:${port}`,
    close: async () => {
      // 큐를 먼저 멈춰 jobs?wait 장기 대기를 지금 상태로 풀어 준다 — 아니면 server.close 가 그 대기(최대 60초)를 기다린다.
      // 도는 작업은 끝나기를 기다리고, 끝내지 못하고 죽으면 다음 기동이 queued 로 되돌린다.
      const stopped = queue.stop()
      await new Promise<void>((resolve) => {
        // close() 는 부르는 순간의 유휴 연결만 끊는다. 방금 풀린 대기의 연결은 응답 뒤 keep-alive 로 남으므로 닫힐 때까지 거듭 끊는다.
        const sweep = setInterval(() => ('closeIdleConnections' in server ? server.closeIdleConnections() : undefined), 50)
        server.close(() => {
          clearInterval(sweep)
          resolve()
        })
      })
      await stopped
      await lock.release()
      await db.close()
    },
  }
}

/** 서버를 띄우고 SIGTERM·SIGINT 를 받으면 정리한 뒤 돌아온다. */
export async function serveUntilSignal(env: Record<string, string | undefined>): Promise<void> {
  useLogger(createLogger({ ...loadConfig(env).log, name: 'mintage-stamp' }))
  const running = await start(env)
  const signal = await new Promise<NodeJS.Signals>((resolve) => {
    // 거듭 와도 정리를 끝까지 한다.
    process.on('SIGTERM', resolve)
    process.on('SIGINT', resolve)
  })
  log.info(`[server] ${signal}: 종료합니다`)
  await running.close()
}

if (import.meta.main) {
  try {
    await serveUntilSignal(process.env)
    process.exit(0)
  } catch (e) {
    log.error('[server] 오류로 종료합니다', e)
    process.exit(1)
  }
}
