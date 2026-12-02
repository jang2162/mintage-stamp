import { Hono } from 'hono'
import type { BlobStore } from './blobs.ts'
import type { Config } from './config.ts'
import type { Db } from './db.ts'
import { healthRoutes } from './routes/health.ts'

// queue 는 Task 6 에서 채운다.
export type AppDeps = {
  config: Config
  db?: Db
  blobs?: BlobStore
  queue?: unknown
}

export function createApp(_deps: AppDeps): Hono {
  const app = new Hono()
  app.route('/', healthRoutes())
  return app
}
