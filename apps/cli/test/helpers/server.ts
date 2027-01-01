import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTestDb } from '../../../server/test/pg.ts'
import { BlobStorage, createApp, JobQueue, loadConfig, openDb, serve } from '@mintage/server/testing'

export type TestServer = { url: string; adminToken: string; pushToken: string; dataDir: string; stop(): Promise<void> }

/**
 * 임시 디렉터리·빈 포트에 실제 서버를 띄운다. worker: false 면 큐는 작업을 받기만 하고 생성하지 않는다
 * (산출물이 pending 에 머무는 상태를 시험할 때).
 */
export async function startTestServer(opts: { worker?: boolean } = {}): Promise<TestServer> {
  const dataDir = mkdtempSync(join(tmpdir(), 'mintage-cli-server-'))
  const adminToken = 'a'.repeat(32)
  const config = loadConfig({
    AUTH_SECRET: 's'.repeat(32),
    SECRET_ENCRYPTION_KEYS: `k1:${Buffer.alloc(32, 7).toString('base64')}`,
    PUBLIC_URL: 'http://localhost',
    MINTAGE_DATA_DIR: dataDir,
  })
  // 0.2.x 에서 올린 서버다. CLI 가 쓰던 관리자 토큰이 그대로 통해야 한다.
  const database = await createTestDb('roles', { admin: adminToken })
  const db = await openDb({ DATABASE_URL: database.appUrl, DATABASE_POOL_MAX: 5, MIGRATE_ON_START: false, dataDir })
  const blobs = new BlobStorage(dataDir)
  const queue = new JobQueue({ db, blobs, concurrency: 1 })
  if (opts.worker !== false) await queue.start()
  const app = createApp({ config, db, blobs, queue })
  const { server, port } = await new Promise<{ server: ReturnType<typeof serve>; port: number }>((resolve) => {
    const s = serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1' }, (info) => resolve({ server: s, port: info.port }))
  })
  const url = `http://127.0.0.1:${port}`

  const issued = await fetch(`${url}/api/v1/tokens`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'test', scope: 'push' }),
  })
  if (issued.status !== 201) throw new Error(`push token: HTTP ${issued.status}`)
  const pushToken = ((await issued.json()) as { token: string }).token

  return {
    url,
    adminToken,
    pushToken,
    dataDir,
    async stop() {
      const stopped = queue.stop()
      await new Promise<void>((resolve) => {
        if ('closeAllConnections' in server) server.closeAllConnections()
        server.close(() => resolve())
      })
      await stopped
      await db.close()
      await database.drop()
      rmSync(dataDir, { recursive: true, force: true })
    },
  }
}
