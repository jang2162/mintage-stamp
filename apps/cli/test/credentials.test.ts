import { mkdtempSync, readFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readToken, saveToken } from '../src/credentials.ts'

const tmp = (): string => mkdtempSync(join(tmpdir(), 'mintage-cred-'))

describe('credentials', () => {
  it('token precedence and file mode 600', () => {
    const xdg = tmp()
    const env: Record<string, string | undefined> = { XDG_CONFIG_HOME: xdg }
    expect(readToken('https://a.example.com', env)).toBeNull()

    saveToken('https://a.example.com/', 'tok-a', env)
    saveToken('https://b.example.com:8443', 'tok-b', env)
    const file = join(xdg, 'mintage', 'credentials.json')
    expect(statSync(file).mode & 0o777).toBe(0o600)
    expect(statSync(join(xdg, 'mintage')).mode & 0o777).toBe(0o700)
    expect(Object.keys(JSON.parse(readFileSync(file, 'utf8')).servers).sort()).toEqual([
      'https://a.example.com',
      'https://b.example.com:8443',
    ])

    // 서버 origin 별로 읽는다 — 경로가 붙어도 같은 origin 이다.
    expect(readToken('https://a.example.com/x', env)).toBe('tok-a')
    expect(readToken('https://b.example.com:8443', env)).toBe('tok-b')
    expect(readToken('https://c.example.com', env)).toBeNull()

    // MINTAGE_TOKEN 이 파일보다 우선한다.
    expect(readToken('https://a.example.com', { ...env, MINTAGE_TOKEN: 'from-env' })).toBe('from-env')

    // 덮어써도 600 을 지킨다.
    saveToken('https://a.example.com', 'tok-a2', env)
    expect(statSync(file).mode & 0o777).toBe(0o600)
    expect(readToken('https://a.example.com', env)).toBe('tok-a2')
  })

  it('falls back to ~/.config without XDG_CONFIG_HOME', () => {
    const home = tmp()
    saveToken('http://127.0.0.1:9', 't', { HOME: home })
    expect(statSync(join(home, '.config', 'mintage', 'credentials.json')).isFile()).toBe(true)
    expect(readToken('http://127.0.0.1:9', { HOME: home })).toBe('t')
  })
})
