import { Hono } from 'hono'
import type { AppEnv } from './auth.ts'
import type { BlobStore } from './blobs.ts'
import type { Config } from './config.ts'
import type { Db } from './db.ts'
import { healthRoutes } from './routes/health.ts'
import { tokenRoutes } from './routes/tokens.ts'
import type { JobQueue } from './worker.ts'

export type AppDeps = {
  config: Config
  db: Db
  blobs?: BlobStore
  queue?: JobQueue
}

export function createApp(deps: AppDeps): Hono<AppEnv> {
  // 타입을 우회한 호출이 조용히 빈 저장소로 뜨지 않게 한다.
  if (!deps.db) throw new Error('createApp: db 가 필요하다')
  const resolved = { config: deps.config, db: deps.db }
  const app = new Hono<AppEnv>()
  app.use('*', async (c, next) => {
    c.set('deps', resolved)
    await next()
  })
  app.route('/', healthRoutes())
  app.route('/', tokenRoutes())
  return app
}
