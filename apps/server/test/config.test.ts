import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { formatConfigCheck } from '@sillplate/config'
import { describe, expect, it } from 'vitest'
import { check, ConfigError, loadConfig, schema } from '../src/config.ts'
import { configFiles } from '../src/config-files.ts'
import { SECRET, SECRETS } from './env.ts'

const base = {
  ...SECRETS,
  PUBLIC_URL: 'https://stamp.example.com',
}

describe('loadConfig', () => {
  it('requires the two secrets and the public url', () => {
    for (const name of ['AUTH_SECRET', 'SECRET_ENCRYPTION_KEYS', 'PUBLIC_URL']) {
      expect(() => loadConfig({ ...base, [name]: '' }), name).toThrow(new RegExp(name))
    }
    expect(() => loadConfig({})).toThrow(ConfigError)
  })

  it('rejects a short cookie secret', () => {
    expect(() => loadConfig({ ...base, AUTH_SECRET: 'a'.repeat(31) })).toThrow(/AUTH_SECRET/)
  })

  it('public url trailing slash removed', () => {
    const c = loadConfig({ ...base, PUBLIC_URL: 'https://stamp.example.com//' })
    expect(c.publicUrl).toBe('https://stamp.example.com')
  })

  it('rejects public url without http(s) scheme', () => {
    expect(() => loadConfig({ ...base, PUBLIC_URL: 'stamp.example.com' })).toThrow(/PUBLIC_URL/)
  })

  it('applies defaults', () => {
    expect(loadConfig(base)).toEqual({
      dataDir: '/data',
      publicUrl: 'https://stamp.example.com',
      host: '0.0.0.0',
      port: 3000,
      workers: 2,
      maxUploadBytes: 20 * 1024 * 1024,
      publicValues: { deploymentMode: 'selfhost', publicUrl: 'https://stamp.example.com' },
      log: { level: 'info', format: 'json' },
      auth: { PUBLIC_URL: 'https://stamp.example.com', DEPLOYMENT_MODE: 'selfhost', TRUST_PROXY: undefined, AUTH_SECRET: SECRET },
      encryptionKeys: SECRETS.SECRET_ENCRYPTION_KEYS,
    })
  })

  it('takes proxy addresses, not a switch', () => {
    expect(loadConfig({ ...base, TRUST_PROXY: '172.16.0.0/12' }).auth.TRUST_PROXY).toBe('172.16.0.0/12')
    expect(loadConfig({ ...base, TRUST_PROXY: 'uniquelocal' }).auth.TRUST_PROXY).toBe('uniquelocal')
    expect(() => loadConfig({ ...base, TRUST_PROXY: '1' })).toThrow(/TRUST_PROXY/)
  })

  it('starts with the variables of 0.2.x left over, and says what replaced them without printing a value', () => {
    const old = { MINTAGE_ADMIN_TOKEN: 'old-admin-token-that-is-not-read', MINTAGE_TRUST_PROXY: '1' }
    const warnings: string[] = []
    expect(loadConfig({ ...base, ...old }, (w) => warnings.push(w))).toEqual(loadConfig(base))
    const text = warnings.join('\n')
    expect(text).toMatch(/MINTAGE_ADMIN_TOKEN.*더 이상 쓰지 않습니다.*되돌릴 일이 없으면/)
    expect(text).toMatch(/MINTAGE_TRUST_PROXY.*TRUST_PROXY에 프록시의 주소/)
    expect(text).not.toContain(old.MINTAGE_ADMIN_TOKEN)
    // compose 는 없는 값을 빈 글자로 넘긴다.
    const quiet: string[] = []
    loadConfig({ ...base, TRUST_PROXY: '10.0.0.1', MINTAGE_ADMIN_TOKEN: '', MINTAGE_TRUST_PROXY: '' }, (w) => quiet.push(w))
    expect(quiet).toEqual([])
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

  it('empty optional values fall back to the defaults', () => {
    // compose 는 비운 선택 값을 빈 글자로 넘긴다.
    const c = loadConfig({ ...base, TRUST_PROXY: '', MINTAGE_WORKERS: '', PORT: '8080', MINTAGE_WEB_DIR: '/app/web' })
    expect(c).toMatchObject({ workers: 2, port: 8080, webDir: '/app/web' })
  })

  it('refuses a renamed variable and names the new one, together with every other problem', () => {
    const old = { ...SECRETS, MINTAGE_PUBLIC_URL: 'https://a.example' }
    expect(() => loadConfig(old)).toThrow('MINTAGE_PUBLIC_URL의 이름이 PUBLIC_URL로 변경됐습니다')
    // 새 이름이 함께 있어도 멈춘다. 둘 가운데 무엇을 쓰는지 짐작하게 두지 않는다.
    expect(() => loadConfig({ ...base, ...old })).toThrow('MINTAGE_PUBLIC_URL의 이름이 PUBLIC_URL로 변경됐습니다')
    expect(() => loadConfig({ ...old, MINTAGE_WORKERS: '9' })).toThrow(/변경됐습니다[\s\S]*MINTAGE_WORKERS/)
    expect(loadConfig({ ...base, MINTAGE_PUBLIC_URL: '' }).publicUrl).toBe(base.PUBLIC_URL)
  })

  it('reports every problem at once and never prints the secret', () => {
    const token = 'short-secret'
    const run = () => loadConfig({ AUTH_SECRET: token, MINTAGE_WORKERS: '9', PORT: 'x' })
    expect(run).toThrow(/AUTH_SECRET[\s\S]*MINTAGE_WORKERS|MINTAGE_WORKERS[\s\S]*AUTH_SECRET/)
    expect(run).toThrow(/PUBLIC_URL/)
    expect(run).toThrow(/PORT/)
    expect(run).not.toThrow(new RegExp(token))
    const shown = formatConfigCheck(check(base), schema).text
    expect(shown).toContain('AUTH_SECRET=****')
    expect(shown).toContain('SECRET_ENCRYPTION_KEYS=****')
    for (const secret of Object.values(SECRETS)) expect(shown).not.toContain(secret)
  })

  it('refuses cloud mode', () => {
    expect(() => loadConfig({ ...base, DEPLOYMENT_MODE: 'cloud' })).toThrow(/DEPLOYMENT_MODE/)
  })

  it('reads the secret from a file', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'mintage-config-')), 'token')
    writeFileSync(file, `${SECRET}\n`)
    const { AUTH_SECRET: _, ...rest } = base
    expect(loadConfig({ ...rest, AUTH_SECRET_FILE: file }).auth.AUTH_SECRET).toBe(SECRET)
  })

  it('generated settings files are up to date', () => {
    for (const { path, text } of configFiles()) expect(readFileSync(path, 'utf8'), String(path)).toBe(text)
  })
})
