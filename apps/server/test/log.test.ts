import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Writable } from 'node:stream'
import { createLogger } from '@sillplate/telemetry'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { log, useLogger } from '../src/log.ts'
import { superPool, testDb } from './pg.ts'

const SERVER = join(import.meta.dirname, '..')

function capture(): string[] {
  const lines: string[] = []
  const stream = new Writable({ write: (chunk, _, done) => (lines.push(String(chunk)), done()) })
  useLogger(createLogger({ level: 'info', format: 'json', name: 't' }, stream))
  return lines
}

afterEach(() => useLogger(undefined))

it('writes errors in any field as message and stack', () => {
  const lines = capture()
  log.info('hello')
  log.error('direct', new Error('one'))
  log.error('nested', { cause: new Error('two'), recordError: new Error('three') })
  const [info, direct, nested] = lines.map((l) => JSON.parse(l))
  expect(info).toMatchObject({ level: 30, msg: 'hello' })
  expect(direct).toMatchObject({ level: 50, msg: 'direct', err: { message: 'one' } })
  expect(nested).toMatchObject({ msg: 'nested', cause: { message: 'two' }, recordError: { message: 'three' } })
  expect(nested.recordError.stack).toContain('log.test.ts')
})

describe('row values stay out of the log', () => {
  /** 값이 `detail` 에 든 오류(제약 위반)와 문구에 든 오류(값의 형식이 틀림). */
  async function errors(): Promise<Error[]> {
    const pool = superPool(await testDb())
    await pool.query(`CREATE TABLE t (v text CHECK (v <> 'customer-secret'))`)
    const failing = [`INSERT INTO t VALUES ('customer-secret')`, `SELECT 'customer-secret'::int`]
    const results = await Promise.allSettled(failing.map((q) => pool.query(q)))
    const found = results.flatMap((r) => (r.status === 'rejected' ? [r.reason as Error & { detail?: string }] : []))
    expect(found.map((e) => `${e.message} ${e.detail}`)).toEqual([
      expect.stringContaining('customer-secret'),
      expect.stringContaining('customer-secret'),
    ])
    return found
  }

  it('with the server logger, in every field', async () => {
    const found = await errors()
    const lines = capture()
    for (const e of found) {
      log.error('direct', e)
      log.error('nested', { cause: e, recordError: e })
    }
    expect(lines.join('')).not.toContain('customer-secret')
    const codes = lines.map((l) => JSON.parse(l)).flatMap(({ err, cause, recordError }) => [err, cause, recordError].filter(Boolean))
    expect(codes.map((e) => e.code)).toEqual(['23514', '23514', '23514', '22P02', '22P02', '22P02'])
  })

  it('on the console, before the logger is set', async () => {
    const found = await errors()
    const written = vi.spyOn(console, 'error').mockImplementation(() => {})
    for (const e of found) {
      log.error('direct', e)
      log.error('nested', { cause: e, recordError: e })
    }
    const shown = JSON.stringify(written.mock.calls)
    written.mockRestore()
    expect(shown).not.toContain('customer-secret')
    expect(shown).toContain('23514')
  })
})

describe('a server that cannot reach its database', () => {
  const serve = (databaseUrl: string) =>
    new Promise<{ code: number | null; output: string }>((resolve) => {
      const child = spawn(process.execPath, ['--import', './src/instrument.ts', 'src/cli.ts', 'serve'], {
        cwd: SERVER,
        env: {
          PATH: process.env.PATH,
          MINTAGE_ADMIN_TOKEN: 'admin-token-that-must-not-be-logged-000',
          PUBLIC_URL: 'https://stamp.example.com',
          MINTAGE_DATA_DIR: mkdtempSync(join(tmpdir(), 'mintage-log-')),
          DATABASE_URL: databaseUrl,
        },
      })
      let output = ''
      child.stdout.on('data', (d) => (output += d))
      child.stderr.on('data', (d) => (output += d))
      child.on('close', (code) => resolve({ code, output }))
    })

  it('says why without the password or the database url', async () => {
    const real = new URL((await testDb()).appUrl)
    real.password = 'p4ss-not-logged'
    const urls = [
      real.toString(),
      'postgres://mintage_app:p4ss-not-logged@127.0.0.1:1/mintage',
      'postgres://mintage_app:p4ss-not-logged@127.0.0.1:port/mintage',
    ]
    for (const [i, { code, output }] of (await Promise.all(urls.map(serve))).entries()) {
      expect(code, urls[i]).toBe(1)
      expect(output.length, urls[i]).toBeGreaterThan(0)
      expect(output).not.toContain('p4ss-not-logged')
      expect(output).not.toContain('postgres://')
      expect(output).not.toContain('admin-token-that-must-not-be-logged')
    }
  })
})
