import { accessSync, constants, existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { serve } from '@hono/node-server'
import { createApp } from './app.ts'
import { BlobStore } from './blobs.ts'
import { ConfigError, loadConfig } from './config.ts'
import { openDb } from './db.ts'
import { currentFontHashes, reconcileAll } from './reconcile.ts'
import { presetRegistry } from './repo/presets.ts'
import { rotateSessionsIfAdminChanged } from './repo/sessions.ts'
import { JobQueue, type JobQueueDeps } from './worker.ts'

export type Running = { url: string; close: () => Promise<void> }

/**
 * 설정 → DB → blob 저장소 → 작업 큐 → 전체 재조정 → HTTP 순으로 띄운다.
 * opts 는 테스트용이다 — port 는 빈 포트(0), generate 는 생성을 늦추거나 바꿔 끼울 때. 운영은 설정만 따른다.
 */
export async function start(
  env: Record<string, string | undefined>,
  opts: { port?: number; generate?: JobQueueDeps['generate'] } = {},
): Promise<Running> {
  const config = loadConfig(env, (message) => console.warn(`경고: ${message}`))
  // 그냥 띄우면 화면을 열 때마다 500 이 난다.
  if (config.webDir && !existsSync(join(config.webDir, 'index.html'))) {
    throw new ConfigError([
      { key: 'MINTAGE_WEB_DIR', message: `${config.webDir} 에 index.html 이 없다(pnpm build:web 으로 빌드했는지 본다)` },
    ])
  }
  mkdirSync(config.dataDir, { recursive: true })
  // 바인드 마운트한 호스트 디렉터리를 컨테이너 사용자가 못 쓰면 SQLite 는 「unable to open database file」 만 남긴다.
  try {
    accessSync(config.dataDir, constants.W_OK)
  } catch {
    const uid = process.getuid?.() ?? '?'
    throw new ConfigError([
      { key: 'MINTAGE_DATA_DIR', message: `${config.dataDir} 에 쓸 수 없다(프로세스 uid ${uid} 에 쓰기 권한을 준다)` },
    ])
  }
  const db = openDb(join(config.dataDir, 'mintage.sqlite'))
  // 관리 토큰을 바꿔 다시 띄웠으면 옛 토큰으로 만든 웹 세션을 모두 끊는다.
  rotateSessionsIfAdminChanged(db, config.adminToken)
  const blobs = new BlobStore(join(config.dataDir, 'blobs'))
  const queue = new JobQueue({ db, blobs, concurrency: config.workers, generate: opts.generate })
  queue.start()

  // 새 core 가 지문을 바꿨으면 여기서 다시 넣는다. 한 프로젝트가 실패해도 나머지와 기동은 계속 간다.
  for (const r of reconcileAll({ db, blobs, fontHashes: await currentFontHashes(db), presets: presetRegistry(db) })) {
    if ('error' in r) console.error(`[reconcile] ${r.project} 기동 재조정 실패`, r.error)
    else if (r.result.queued > 0) console.log(`[reconcile] ${r.project}: 작업 ${r.result.queued}개를 넣었다`)
  }
  queue.kick()

  const app = createApp({ config, db, blobs, queue })
  const { server, port } = await new Promise<{ server: ReturnType<typeof serve>; port: number }>((resolve) => {
    const s = serve({ fetch: app.fetch, port: opts.port ?? config.port, hostname: config.host }, (info) =>
      resolve({ server: s, port: info.port }),
    )
  })
  console.log(`[server] ${port} 포트에서 듣는다 (${config.publicUrl})`)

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
      db.close()
    },
  }
}

/** 서버를 띄우고 SIGTERM·SIGINT 를 받으면 정리한 뒤 돌아온다. */
export async function serveUntilSignal(env: Record<string, string | undefined>): Promise<void> {
  const running = await start(env)
  const signal = await new Promise<NodeJS.Signals>((resolve) => {
    // 거듭 와도 정리를 끝까지 한다.
    process.on('SIGTERM', resolve)
    process.on('SIGINT', resolve)
  })
  console.log(`[server] ${signal} — 종료한다`)
  await running.close()
}

if (import.meta.main) {
  try {
    await serveUntilSignal(process.env)
    process.exit(0)
  } catch (e) {
    console.error('[server] 오류로 끝난다', e)
    process.exit(1)
  }
}
