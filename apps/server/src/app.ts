import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { apiError, type AppEnv } from './auth.ts'
import type { BlobStore } from './blobs.ts'
import type { Config } from './config.ts'
import type { Db } from './db.ts'
import { RenderLimiter } from './render-limit.ts'
import { assetRoutes } from './routes/assets.ts'
import { configRoutes } from './routes/config.ts'
import { fontRoutes } from './routes/fonts.ts'
import { healthRoutes } from './routes/health.ts'
import { jobRoutes } from './routes/jobs.ts'
import { llmsRoutes } from './routes/llms.ts'
import { outputRoutes } from './routes/outputs.ts'
import { presetRoutes } from './routes/presets.ts'
import { projectRoutes } from './routes/projects.ts'
import { renderRoutes } from './routes/render.ts'
import { sessionRoutes } from './routes/session.ts'
import { sourceRoutes } from './routes/sources.ts'
import { templateRoutes } from './routes/templates.ts'
import { tokenRoutes } from './routes/tokens.ts'
import { webRoutes } from './web.ts'
import type { JobQueue } from './worker.ts'

export type AppDeps = {
  config: Config
  db: Db
  blobs?: BlobStore
  queue?: JobQueue
  /** 미리보기 렌더의 동시성·대기·시간 제한. 없으면 기본값(동시 2, 대기 5초, 한 장 10초)으로 만든다. */
  renderLimiter?: RenderLimiter
}

export function createApp(deps: AppDeps): Hono<AppEnv> {
  // 타입을 우회한 호출이 조용히 빈 저장소로 뜨지 않게 한다.
  if (!deps.db) throw new Error('createApp: db 가 필요하다')
  // blobs·queue 가 없으면 쓰기 라우트가 500 으로 드러낸다(health·토큰만 쓰는 테스트는 없이 띄운다).
  const resolved = {
    config: deps.config,
    db: deps.db,
    blobs: deps.blobs,
    queue: deps.queue,
    renderLimiter: deps.renderLimiter ?? new RenderLimiter(),
  }
  const app = new Hono<AppEnv>()
  app.use('*', async (c, next) => {
    c.set('deps', resolved)
    await next()
    // 모든 응답(API·웹·오류·없는 경로)에서 브라우저가 content-type 을 추측해 다른 형식으로 해석하지 않게 한다.
    c.res.headers.set('x-content-type-options', 'nosniff')
  })
  app.route('/', healthRoutes())
  app.route('/', llmsRoutes())
  app.route('/', sessionRoutes())
  app.route('/', tokenRoutes())
  app.route('/', projectRoutes())
  app.route('/', sourceRoutes())
  app.route('/', configRoutes())
  app.route('/', templateRoutes())
  app.route('/', assetRoutes())
  app.route('/', fontRoutes())
  app.route('/', renderRoutes())
  app.route('/', outputRoutes())
  app.route('/', jobRoutes())
  app.route('/', presetRoutes())
  if (deps.config.webDir) app.route('/', webRoutes(deps.config.webDir))
  // 모든 오류를 ApiError 모양으로 돌려준다. 원인은 로그에만 남기고 본문에 내부 정보를 싣지 않는다.
  app.notFound((c) => apiError(c, 404, 'not_found', `없는 경로다: ${c.req.method} ${c.req.path}`))
  app.onError((err, c) => {
    if (err instanceof HTTPException && err.status < 500) return apiError(c, err.status, 'http_error', err.message)
    console.error(`[app] ${c.req.method} ${c.req.path} 처리 중 오류`, err)
    return apiError(c, 500, 'internal', '서버 내부 오류')
  })
  return app
}
