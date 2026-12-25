import { API_LEVEL, CORE_VERSION, RENDERER_VERSION } from '@mintage/core'
import type { HealthResponse } from '@mintage/core'
import { Hono } from 'hono'
import pkg from '../../package.json' with { type: 'json' }

export function healthRoutes(): Hono {
  const app = new Hono()
  app.get('/api/v1/health', (c) =>
    c.json({
      ok: true,
      version: pkg.version,
      api: API_LEVEL,
      core: CORE_VERSION,
      renderer: RENDERER_VERSION,
      orgPaths: true,
    } satisfies HealthResponse),
  )
  return app
}
