import { builtinPresets, formatPresetTable } from '@mintage/core'
import { Hono } from 'hono'
import { requireScope, type AppEnv } from '../auth.ts'

export function presetRoutes(): Hono<AppEnv> {
  const app = new Hono<AppEnv>()
  app.get('/api/v1/presets', requireScope('read'), (c) => {
    const presets = builtinPresets.list()
    if (c.req.query('format') === 'table') {
      return c.body(formatPresetTable(presets), 200, { 'content-type': 'text/plain; charset=utf-8' })
    }
    return c.json(presets)
  })
  return app
}
