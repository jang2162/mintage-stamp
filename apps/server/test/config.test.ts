import { describe, expect, it } from 'vitest'
import { ConfigError, loadConfig } from '../src/config.ts'

const base = {
  MINTAGE_ADMIN_TOKEN: 'a'.repeat(32),
  MINTAGE_PUBLIC_URL: 'https://stamp.example.com',
}

describe('loadConfig', () => {
  it('config requires admin token and public url', () => {
    expect(() => loadConfig({ MINTAGE_PUBLIC_URL: base.MINTAGE_PUBLIC_URL })).toThrow(/MINTAGE_ADMIN_TOKEN/)
    expect(() => loadConfig({ MINTAGE_ADMIN_TOKEN: base.MINTAGE_ADMIN_TOKEN })).toThrow(/MINTAGE_PUBLIC_URL/)
    expect(() => loadConfig({})).toThrow(ConfigError)
  })

  it('config rejects short admin token', () => {
    expect(() => loadConfig({ ...base, MINTAGE_ADMIN_TOKEN: 'a'.repeat(31) })).toThrow(/MINTAGE_ADMIN_TOKEN/)
  })

  it('public url trailing slash removed', () => {
    const c = loadConfig({ ...base, MINTAGE_PUBLIC_URL: 'https://stamp.example.com//' })
    expect(c.publicUrl).toBe('https://stamp.example.com')
  })

  it('rejects public url without http(s) scheme', () => {
    expect(() => loadConfig({ ...base, MINTAGE_PUBLIC_URL: 'stamp.example.com' })).toThrow(/MINTAGE_PUBLIC_URL/)
  })

  it('applies defaults', () => {
    expect(loadConfig(base)).toEqual({
      dataDir: '/data',
      adminToken: base.MINTAGE_ADMIN_TOKEN,
      publicUrl: 'https://stamp.example.com',
      port: 8080,
      workers: 2,
      maxUploadBytes: 20 * 1024 * 1024,
      trustProxy: false,
    })
  })

  it('trust proxy is 0 or 1', () => {
    expect(loadConfig({ ...base, MINTAGE_TRUST_PROXY: '1' }).trustProxy).toBe(true)
    expect(loadConfig({ ...base, MINTAGE_TRUST_PROXY: '0' }).trustProxy).toBe(false)
    expect(() => loadConfig({ ...base, MINTAGE_TRUST_PROXY: 'true' })).toThrow(/MINTAGE_TRUST_PROXY/)
  })

  it('reads data dir, port and workers', () => {
    const c = loadConfig({ ...base, MINTAGE_DATA_DIR: '/x', PORT: '3000', MINTAGE_WORKERS: '8' })
    expect(c).toMatchObject({ dataDir: '/x', port: 3000, workers: 8 })
  })

  it('rejects workers outside 1-8 and bad port', () => {
    expect(() => loadConfig({ ...base, MINTAGE_WORKERS: '0' })).toThrow(/MINTAGE_WORKERS/)
    expect(() => loadConfig({ ...base, MINTAGE_WORKERS: '9' })).toThrow(/MINTAGE_WORKERS/)
    expect(() => loadConfig({ ...base, MINTAGE_WORKERS: 'x' })).toThrow(/MINTAGE_WORKERS/)
    expect(() => loadConfig({ ...base, PORT: '0' })).toThrow(/PORT/)
  })
})
