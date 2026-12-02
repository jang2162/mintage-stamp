import { CORE_VERSION, RENDERER_VERSION } from '@mintage/core'
import { Hono } from 'hono'
import pkg from '../../package.json' with { type: 'json' }

export const API_LEVEL = 1

export function healthRoutes(): Hono {
  const app = new Hono()
  app.get('/api/v1/health', (c) =>
    c.json({
      ok: true,
      version: pkg.version,
      api: API_LEVEL,
      core: CORE_VERSION,
      renderer: RENDERER_VERSION,
    }),
  )
  return app
}
