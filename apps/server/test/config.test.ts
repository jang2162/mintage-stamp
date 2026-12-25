import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { formatConfigCheck, getEnvMeta } from '@sillplate/config'
import { describe, expect, it } from 'vitest'
import { check, ConfigError, loadConfig, schema } from '../src/config.ts'
import { configFiles } from '../src/config-files.ts'

const base = {
  MINTAGE_ADMIN_TOKEN: 'a'.repeat(32),
  MINTAGE_PUBLIC_URL: 'https://stamp.example.com',
}

describe('loadConfig', () => {
  it('config requires admin token and public url', () => {
    expect(() => loadConfig({ MINTAGE_PUBLIC_URL: base.MINTAGE_PUBLIC_URL })).toThrow(/MINTAGE_ADMIN_TOKEN/)
    expect(() => loadConfig({ MINTAGE_ADMIN_TOKEN: base.MINTAGE_ADMIN_TOKEN })).toThrow(/PUBLIC_URL/)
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
    expect(() => loadConfig({ ...base, MINTAGE_PUBLIC_URL: 'stamp.example.com' })).toThrow(/PUBLIC_URL/)
  })

  it('applies defaults', () => {
    expect(loadConfig(base)).toEqual({
      dataDir: '/data',
      adminToken: base.MINTAGE_ADMIN_TOKEN,
      publicUrl: 'https://stamp.example.com',
      host: '0.0.0.0',
      port: 8080,
      workers: 2,
      maxUploadBytes: 20 * 1024 * 1024,
      trustProxy: false,
      publicValues: { deploymentMode: 'selfhost', publicUrl: 'https://stamp.example.com' },
      log: { level: 'info', format: 'json' },
    })
  })

  it('trust proxy is 0/1 or true/false', () => {
    expect(loadConfig({ ...base, MINTAGE_TRUST_PROXY: '1' }).trustProxy).toBe(true)
    expect(loadConfig({ ...base, MINTAGE_TRUST_PROXY: '0' }).trustProxy).toBe(false)
    expect(loadConfig({ ...base, MINTAGE_TRUST_PROXY: 'true' }).trustProxy).toBe(true)
    expect(() => loadConfig({ ...base, MINTAGE_TRUST_PROXY: 'yes' })).toThrow(/MINTAGE_TRUST_PROXY/)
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

  it('the new name wins and the old name warns', () => {
    const warnings: string[] = []
    expect(loadConfig(base, (m) => warnings.push(m)).publicUrl).toBe('https://stamp.example.com')
    expect(warnings).toEqual([expect.stringContaining('MINTAGE_PUBLIC_URL')])
    expect(loadConfig({ ...base, PUBLIC_URL: 'http://localhost:1' }).publicUrl).toBe('http://localhost:1')
  })

  it('an environment written for 0.1.0 still loads', () => {
    // compose 는 비운 선택 값을 빈 글자로 넘긴다.
    const c = loadConfig({ ...base, MINTAGE_TRUST_PROXY: '1', MINTAGE_WORKERS: '', PORT: '8080', MINTAGE_WEB_DIR: '/app/web' })
    expect(c).toMatchObject({ trustProxy: true, workers: 2, port: 8080, webDir: '/app/web' })
  })

  it('reports every problem at once and never prints the token', () => {
    const token = 'short-secret'
    const run = () => loadConfig({ MINTAGE_ADMIN_TOKEN: token, MINTAGE_WORKERS: '9', PORT: 'x' })
    expect(run).toThrow(/MINTAGE_ADMIN_TOKEN[\s\S]*MINTAGE_WORKERS|MINTAGE_WORKERS[\s\S]*MINTAGE_ADMIN_TOKEN/)
    expect(run).toThrow(/PUBLIC_URL/)
    expect(run).toThrow(/PORT/)
    expect(run).not.toThrow(new RegExp(token))
    const shown = formatConfigCheck(check(base), schema).text
    expect(shown).toContain('MINTAGE_ADMIN_TOKEN=****')
    expect(shown).not.toContain(base.MINTAGE_ADMIN_TOKEN)
  })

  it('refuses cloud mode', () => {
    expect(() => loadConfig({ ...base, DEPLOYMENT_MODE: 'cloud' })).toThrow(/DEPLOYMENT_MODE/)
  })

  it('reads the admin token from a file', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'mintage-config-')), 'token')
    writeFileSync(file, `${base.MINTAGE_ADMIN_TOKEN}\n`)
    expect(loadConfig({ PUBLIC_URL: 'http://localhost', MINTAGE_ADMIN_TOKEN_FILE: file }).adminToken).toBe(base.MINTAGE_ADMIN_TOKEN)
  })

  it('compose passes only variables the server knows', () => {
    const compose = readFileSync(new URL('../../../compose.yaml', import.meta.url), 'utf8')
    const passed = [...compose.matchAll(/^ {6}([A-Z][A-Z0-9_]*):/gm)].map((m) => m[1]!)
    expect(passed).toContain('MINTAGE_ADMIN_TOKEN')
    const known = Object.entries(schema.shape).flatMap(([key, field]) => [key, ...(getEnvMeta(field)?.aliases ?? [])])
    expect(passed.filter((key) => !known.includes(key))).toEqual([])
  })

  it('generated settings files are up to date', () => {
    for (const { path, text } of configFiles()) expect(readFileSync(path, 'utf8'), String(path)).toBe(text)
  })
})
