import { API_LEVEL, CORE_VERSION, RENDERER_VERSION } from '@mintage/core'
import { describe, expect, it } from 'vitest'
import { bareApp } from './bare-app.ts'
import { loadConfig } from '../src/config.ts'

describe('GET /api/v1/health', () => {
  it('health is public and reports api level', async () => {
    const config = loadConfig({
      MINTAGE_ADMIN_TOKEN: 'a'.repeat(32),
      MINTAGE_PUBLIC_URL: 'https://stamp.example.com',
    })
    const app = bareApp(config)
    const res = await app.request('/api/v1/health')
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.ok).toBe(true)
    expect(body.api).toBe(API_LEVEL)
    expect(body.core).toBe(CORE_VERSION)
    expect(body.renderer).toBe(RENDERER_VERSION)
    expect(typeof body.version).toBe('string')
  })
})
