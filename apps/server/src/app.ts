import { Hono } from 'hono'
import type { AppEnv } from './auth.ts'
import type { BlobStore } from './blobs.ts'
import type { Config } from './config.ts'
import { openDb, type Db } from './db.ts'
import { healthRoutes } from './routes/health.ts'
import { tokenRoutes } from './routes/tokens.ts'

// queue 는 Task 6 에서 채운다.
export type AppDeps = {
  config: Config
  db?: Db
  blobs?: BlobStore
  queue?: unknown
}

export function createApp(deps: AppDeps): Hono<AppEnv> {
  const resolved = { config: deps.config, db: deps.db ?? openDb(':memory:') }
  const app = new Hono<AppEnv>()
  app.use('*', async (c, next) => {
    c.set('deps', resolved)
    await next()
  })
  app.route('/', healthRoutes())
  app.route('/', tokenRoutes())
  return app
}
