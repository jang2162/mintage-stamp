import { accessSync, constants, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { serve } from '@hono/node-server'
import { createApp } from './app.ts'
import { BlobStore } from './blobs.ts'
import { ConfigError, loadConfig } from './config.ts'
import { openDb } from './db.ts'
import { currentFontHashes, reconcileAll } from './reconcile.ts'
import { JobQueue } from './worker.ts'

export type Running = { url: string; close: () => Promise<void> }

/**
 * 설정 → DB → blob 저장소 → 작업 큐 → 전체 재조정 → HTTP 순으로 띄운다.
 * opts.port 는 테스트가 빈 포트(0)를 쓰려고 줄 때만 쓴다 — 운영은 PORT 설정을 따른다.
 */
export async function start(env: Record<string, string | undefined>, opts: { port?: number } = {}): Promise<Running> {
  const config = loadConfig(env)
  mkdirSync(config.dataDir, { recursive: true })
  // 바인드 마운트한 호스트 디렉터리를 컨테이너 사용자가 못 쓰면 SQLite 는 「unable to open database file」 만 남긴다.
  try {
    accessSync(config.dataDir, constants.W_OK)
  } catch {
    const uid = process.getuid?.() ?? '?'
    throw new ConfigError('MINTAGE_DATA_DIR', `${config.dataDir} 에 쓸 수 없다(프로세스 uid ${uid} 에 쓰기 권한을 준다)`)
  }
  const db = openDb(join(config.dataDir, 'mintage.sqlite'))
  const blobs = new BlobStore(join(config.dataDir, 'blobs'))
  const queue = new JobQueue({ db, blobs, concurrency: config.workers })
  queue.start()

  // 새 core 가 지문을 바꿨으면 여기서 다시 넣는다. 한 프로젝트가 실패해도 나머지와 기동은 계속 간다.
  for (const r of reconcileAll({ db, blobs, fontHashes: await currentFontHashes(db) })) {
    if ('error' in r) console.error(`[reconcile] ${r.project} 기동 재조정 실패`, r.error)
    else if (r.result.queued > 0) console.log(`[reconcile] ${r.project}: 작업 ${r.result.queued}개를 넣었다`)
  }
  queue.kick()

  const app = createApp({ config, db, blobs, queue })
  const { server, port } = await new Promise<{ server: ReturnType<typeof serve>; port: number }>((resolve) => {
    const s = serve({ fetch: app.fetch, port: opts.port ?? config.port }, (info) => resolve({ server: s, port: info.port }))
  })
  console.log(`[server] ${port} 포트에서 듣는다 (${config.publicUrl})`)

  return {
    url: `http://127.0.0.1:${port}`,
    close: async () => {
      // 새 요청을 막고, 도는 작업이 끝나기를 기다린 뒤 DB 를 닫는다.
      await new Promise<void>((resolve) => server.close(() => resolve()))
      await queue.stop()
      db.close()
    },
  }
}

if (import.meta.main) {
  const running = await start(process.env)
  let closing = false
  const shutdown = (signal: string) => {
    if (closing) return
    closing = true
    console.log(`[server] ${signal} — 종료한다`)
    running.close().then(
      () => process.exit(0),
      (e) => {
        console.error('[server] 종료 중 오류', e)
        process.exit(1)
      },
    )
  }
  process.on('SIGTERM', () => shutdown('SIGTERM'))
  process.on('SIGINT', () => shutdown('SIGINT'))
}
