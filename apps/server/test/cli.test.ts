import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { runCli } from '../src/cli.ts'
import { editSqlite, fixtureDir, snapshot } from './fixture-data.ts'
import { testDb } from './pg.ts'

const env = (url: string, dataDir = '/nonexistent') => ({
  PUBLIC_URL: 'http://localhost',
  MINTAGE_ADMIN_TOKEN: 'a'.repeat(32),
  MINTAGE_DATA_DIR: dataDir,
  DATABASE_URL: url,
})

async function cli(args: string, vars: Record<string, string | undefined>) {
  const out: string[] = []
  const err: string[] = []
  const code = await runCli(args.split(' '), vars, { out: (l) => out.push(l), err: (l) => err.push(l) })
  return { code, out: out.join('\n'), err: err.join('\n') }
}

describe('mintage-server', () => {
  it('migrate and migrate status', async () => {
    const vars = env((await testDb('roles', { migrated: false })).ownerUrl, mkdtempSync(join(tmpdir(), 'mintage-cli-')))
    expect(await cli('migrate status', vars)).toMatchObject({
      code: 0,
      out: expect.stringMatching(/미정[\s\S]*남음: 2건[\s\S]*서비스 남음: 1건/),
    })
    expect(await cli('migrate', vars)).toMatchObject({ code: 0, err: '' })
    expect(await cli('migrate status', vars)).toMatchObject({
      code: 0,
      out: expect.stringMatching(/roles[\s\S]*남음: 0건[\s\S]*서비스 남음: 0건/),
    })
  })

  it('config check hides secrets and reports the database mode', async () => {
    const vars = env((await testDb()).appUrl)
    const ok = await cli('config check', vars)
    expect(ok).toMatchObject({ code: 0, out: expect.stringContaining('DB 모드: roles') })
    expect(ok.out).toContain('DATABASE_URL=****')
    expect(ok.out).not.toContain(vars.MINTAGE_ADMIN_TOKEN)
    const down = await cli('config check', { ...vars, DATABASE_URL: 'postgres://x:secret@127.0.0.1:1/x' })
    expect(down).toMatchObject({ code: 0, out: expect.stringContaining('확인 불가') })
    expect(down.out).not.toContain('secret')
  })

  it('missing database url and unknown command', async () => {
    const missing = await cli('migrate', { ...env(''), DATABASE_URL: undefined })
    expect(missing).toMatchObject({ code: 1, err: expect.stringContaining('DATABASE_URL') })
    expect(await cli('migrat', env(''))).toMatchObject({ code: 2, err: expect.stringContaining('사용법') })
  })
})

describe('sqlite commands', () => {
  it('check, migrate, compare', async () => {
    const dir = fixtureDir()
    const vars = { ...env((await testDb('roles', { migrated: false })).ownerUrl), MINTAGE_DATA_DIR: dir }
    const before = snapshot(dir)
    // DB 가 없어도 된다.
    expect(await cli('sqlite check', { ...vars, DATABASE_URL: undefined })).toMatchObject({
      code: 0,
      err: '',
      out: expect.stringContaining('가져올 수 있습니다.'),
    })
    expect(snapshot(dir)).toEqual(before)
    expect(await cli('sqlite compare', vars)).toMatchObject({ code: 1, err: expect.stringContaining('migrate') })
    expect(await cli('migrate status', vars)).toMatchObject({ out: expect.stringMatching(/서비스 남음: 2건[\s\S]*가져오기 전/) })
    expect(await cli('migrate', vars)).toMatchObject({ code: 0, err: '', out: expect.stringContaining('모두 가져왔습니다') })
    expect(await cli('sqlite compare', vars)).toMatchObject({ code: 0, out: expect.stringContaining('모두 일치합니다.') })
    editSqlite(dir, `UPDATE projects SET created_at = '2030-01-01T00:00:00.000Z' WHERE slug = 'tote'`)
    expect(await cli('sqlite compare', vars)).toMatchObject({
      code: 1,
      out: expect.stringMatching(/projects .*다름[\s\S]*1개 테이블이 다릅니다/),
    })
  })

  it('check lists every problem', async () => {
    const dir = fixtureDir()
    editSqlite(dir, 'ALTER TABLE outputs DROP COLUMN files_fingerprint', 'DROP TABLE assets')
    const result = await cli('sqlite check', { ...env('x'), MINTAGE_DATA_DIR: dir })
    expect(result).toMatchObject({ code: 1, err: expect.stringMatching(/assets[\s\S]*files_fingerprint|files_fingerprint[\s\S]*assets/) })
  })
})
