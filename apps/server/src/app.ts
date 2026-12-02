import { Hono } from 'hono'
import type { Config } from './config.ts'
import { healthRoutes } from './routes/health.ts'

// db·blobs·queue 는 Task 3·6 에서 채운다.
export type AppDeps = {
  config: Config
  db?: unknown
  blobs?: unknown
  queue?: unknown
}

export function createApp(_deps: AppDeps): Hono {
  const app = new Hono()
  app.route('/', healthRoutes())
  return app
}
