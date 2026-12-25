import { describe, expect, it } from 'vitest'
import { runCli } from '../src/cli.ts'
import { testDb } from './pg.ts'

const env = (url: string) => ({
  PUBLIC_URL: 'http://localhost',
  MINTAGE_ADMIN_TOKEN: 'a'.repeat(32),
  MINTAGE_DATA_DIR: '/nonexistent',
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
    const vars = env((await testDb('roles', { migrated: false })).ownerUrl)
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
