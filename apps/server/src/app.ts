import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import type { Auth } from '@sillplate/auth'
import { mountAuth } from '@sillplate/auth/hono'
import { checkRoutes, mountCore } from '@sillplate/http/hono'
import { HttpProblem } from '@sillplate/http'
import { DEFAULT_ORG_ID } from '@sillplate/config'
import type { AppEnv, Org } from './auth.ts'
import { defaultOrgOnly, inDefaultOrg, legacyResource, orgResource } from './http/org.ts'
import type { ResolveOrg } from './http/org.ts'
import { apiError, coreProblem } from './http/shape.ts'
import { createLogin } from './login.ts'
import * as previousAdminToken from './repo/previous-admin-token.ts'
import type { PreviousAdminToken, Verdict } from './repo/previous-admin-token.ts'
import { findActiveByHash, touch } from './repo/tokens.ts'
import type { TokenRow } from './repo/tokens.ts'
import type { BlobStorage } from './blobs.ts'
import type { Config } from './config.ts'
import type { Db } from './db.ts'
import { RenderLimiter } from './render-limit.ts'
import { assetRoutes } from './routes/assets.ts'
import { configRoutes } from './routes/config.ts'
import { fontRoutes } from './routes/fonts.ts'
import { healthRoutes } from './routes/health.ts'
import { jobRoutes } from './routes/jobs.ts'
import { llmsRoutes } from './routes/llms.ts'
import { blobRoutes, outputRoutes } from './routes/outputs.ts'
import { presetRoutes } from './routes/presets.ts'
import { projectRoutes } from './routes/projects.ts'
import { renderRoutes } from './routes/render.ts'
import { sourceRoutes } from './routes/sources.ts'
import { builtinTemplateRoutes, templateRoutes } from './routes/templates.ts'
import { tokenRoutes } from './routes/tokens.ts'
import { webRoutes } from './web.ts'
import type { JobQueue } from './worker.ts'
import { log } from './log.ts'

export type AppDeps = {
  config: Config
  db: Db
  blobs: BlobStorage
  queue: JobQueue
  /** 사람의 로그인. 없으면 `config` 로 만든다. */
  auth?: Auth
  /** 미리보기 렌더의 동시성·대기·시간 제한. 없으면 기본값(동시 2, 대기 5초, 한 장 10초)으로 만든다. */
  renderLimiter?: RenderLimiter
  /** 주소의 조직을 찾는 법. 없으면 `default` 만 받는다. 조직 기능이 생기거나 시험할 때 바꿔 끼운다. */
  resolveOrg?: ResolveOrg
}

/** 라우트가 보는 의존성. DB 와 파일 저장소는 없다. 조직의 것은 `c.get('org')` 로만 닿는다. */
export type RouteDeps = {
  config: Config
  queue: JobQueue
  renderLimiter: RenderLimiter
  auth: Auth
  /** 로그인을 확인할 때만 쓴다. 조직을 알기 전이라 `org` 를 거치지 않는다. */
  tokens: { find(hash: string): Promise<TokenRow | undefined>; touch(row: TokenRow): Promise<void> }
  /** 0.2.x 의 `MINTAGE_ADMIN_TOKEN`. 90일 동안 더 받는다. 조직의 것이 아니라 `org` 로 닿지 않는다. */
  previousAdminToken: { use(token: string): Promise<Verdict>; get(): Promise<PreviousAdminToken | undefined>; revoke(): Promise<boolean> }
}

/** 조직 데이터의 라우트. 새 주소와 옛 주소에 함께 붙는다. 이름은 core 가 `/api/v1/orgs/{orgSlug}/` 아래에서 쓰는 것과 겹치면 안 된다. */
const ORG_RESOURCES: Record<string, (() => Hono<AppEnv>)[]> = {
  projects: [projectRoutes, sourceRoutes, configRoutes, templateRoutes, assetRoutes, renderRoutes, outputRoutes, jobRoutes],
  templates: [builtinTemplateRoutes],
  fonts: [fontRoutes],
  presets: [presetRoutes],
  blobs: [blobRoutes],
}

export function createApp(deps: AppDeps): Hono<AppEnv> {
  // 타입을 우회한 호출이 조용히 빈 저장소로 뜨지 않게 한다.
  if (!deps.db) throw new Error('createApp: db 가 필요하다')
  const { config, db, blobs, queue, resolveOrg = defaultOrgOnly } = deps
  const orgOf = (orgId: string): Org => ({ ...db.tenant(orgId), blobs: blobs.forOrg(orgId) })
  const auth = deps.auth ?? createLogin(config, db.pg)
  const routeDeps: RouteDeps = {
    config,
    queue,
    auth,
    renderLimiter: deps.renderLimiter ?? new RenderLimiter(),
    // 조직이 하나라 기본 조직에서 찾는다. 여럿이 되면 core 의 api-tokens 가 대신한다.
    tokens: {
      find: (hash) => db.tenant(DEFAULT_ORG_ID).run((t) => findActiveByHash(t, hash)),
      touch: (row) => db.tenant(DEFAULT_ORG_ID).run((t) => touch(t, row)),
    },
    previousAdminToken: {
      use: (token) => previousAdminToken.use(db.server, token),
      get: () => previousAdminToken.get(db.server),
      revoke: () => previousAdminToken.revoke(db.server),
    },
  }
  const app = new Hono<AppEnv>()
  app.use('*', async (c, next) => {
    c.set('deps', routeDeps)
    await next()
    // 모든 응답(API·웹·오류·없는 경로)에서 브라우저가 content-type 을 추측해 다른 형식으로 해석하지 않게 한다.
    c.res.headers.set('x-content-type-options', 'nosniff')
  })
  // `/health`, `/ready`, `/api/config` 와 요청 ID. 오류와 404 처리기는 아래에서 이 앱의 것으로 바꾼다.
  mountCore(app, {
    publicConfig: async () => ({ ...config.publicValues, ...(await auth.publicConfig()) }),
    readiness: db.readiness,
  })
  // `/api/auth/*` 를 달고, 첫 설정을 마치기 전의 새 서버에서 아래의 모든 API 를 401 로 막는다.
  mountAuth(app, auth)
  app.route('/', healthRoutes())
  app.route('/', llmsRoutes())
  app.use('/api/v1/tokens', inDefaultOrg(orgOf))
  app.use('/api/v1/tokens/*', inDefaultOrg(orgOf))
  app.route('/api/v1/tokens', tokenRoutes())
  for (const [name, routes] of Object.entries(ORG_RESOURCES)) {
    app.route(`/api/v1/orgs/:orgSlug/${name}`, orgResource({ orgOf, resolveOrg }, routes))
    app.route(`/api/v1/${name}`, legacyResource({ orgOf, resolveOrg }, routes))
  }
  if (deps.config.webDir) app.route('/', webRoutes(deps.config.webDir))
  // 모든 오류를 ApiError 모양으로 돌려준다. 원인은 로그에만 남기고 본문에 내부 정보를 싣지 않는다.
  app.notFound((c) => apiError(c, 404, 'not_found', `없는 경로입니다: ${c.req.method} ${c.req.path}`))
  app.onError((err, c) => {
    if (err instanceof HTTPException && err.status < 500) return apiError(c, err.status, 'http_error', err.message)
    if (err instanceof HttpProblem) return coreProblem(c, err)
    log.error(`[app] ${c.req.method} ${c.req.path} 처리하지 못했습니다 (요청 ${c.get('requestId')})`, err)
    return apiError(c, 500, 'internal', '서버에 문제가 생겼습니다. 다시 시도하세요')
  })
  // 서비스의 경로가 core 의 예약 경로와 겹치면 던진다.
  checkRoutes(app)
  return app
}
