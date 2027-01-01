import { chmodSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sha256Hex } from '@mintage/core'
import { DEFAULT_ORG_ID } from '@sillplate/config'
import { describe, expect, it, onTestFinished } from 'vitest'
import { BlobStorage, BlobStore } from '../src/blobs.ts'
import { runCli } from '../src/cli.ts'
import { migrate } from '../src/pg/migrate.ts'
import { importSqlite } from '../src/sqlite-import/import.ts'
import { orgBlobs, relocateBlobs } from '../src/sqlite-import/relocate-blobs.ts'
import { fixtureDir, snapshot } from './fixture-data.ts'
import { expectEmpty, setup } from './sqlite-rows.ts'
import { SECRET } from './env.ts'

const files = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => e.name)
    .sort()

const pathIn = (root: string, hash: string) => join(root, 'sha256', hash.slice(0, 2), hash.slice(2, 4), hash)
const failing = (code: string) => () => {
  throw Object.assign(new Error(code), { code })
}

describe('BlobStorage', () => {
  it('keeps organizations apart even when the content is the same', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mintage-orgs-'))
    const storage = new BlobStorage(dir)
    const orgB = '00000000-0000-7000-8000-00000000000b'
    const hash = storage.forOrg(DEFAULT_ORG_ID).put(new Uint8Array([1, 2, 3]))
    expect(storage.forOrg(orgB).has(hash)).toBe(false)
    expect(() => storage.forOrg(orgB).get(hash)).toThrow(/ENOENT/)
    expect(storage.forOrg(orgB).put(new Uint8Array([1, 2, 3]))).toBe(hash)
    expect(files(join(dir, 'orgs', orgB))).toEqual([hash])
  })

  it('refuses an id that is not a UUID', () => {
    const storage = new BlobStorage('/nonexistent')
    for (const id of ['', '..', 'default', `${DEFAULT_ORG_ID}/..`]) expect(() => storage.forOrg(id), id).toThrow(/UUID/)
  })
})

describe('moving the 0.1.0 blobs', () => {
  it('links every blob, uses no extra space and leaves the old folder alone', () => {
    const dir = fixtureDir()
    const old = join(dir, 'blobs')
    const before = snapshot(old)
    const hashes = files(old)
    expect(hashes.length).toBeGreaterThan(5)
    writeFileSync(`${pathIn(old, hashes[0]!)}.123.tmp`, 'half')
    writeFileSync(join(old, 'sha256', 'README'), 'not a blob')

    expect(relocateBlobs(dir, DEFAULT_ORG_ID)).toEqual({ linked: hashes.length, copied: 0, existing: 0 })
    const to = orgBlobs(dir, DEFAULT_ORG_ID)
    expect(files(to)).toEqual(hashes)
    const store = new BlobStorage(dir).forOrg(DEFAULT_ORG_ID)
    for (const hash of hashes) {
      expect(sha256Hex(store.get(hash))).toBe(hash)
      expect(statSync(pathIn(to, hash)).ino).toBe(statSync(pathIn(old, hash)).ino)
    }
    expect(snapshot(old)).toMatchObject(before)
    expect(relocateBlobs(dir, DEFAULT_ORG_ID)).toEqual({ linked: 0, copied: 0, existing: hashes.length })
    // 옛 폴더를 지워도 새 폴더의 파일은 남는다.
    rmSync(old, { recursive: true })
    for (const hash of hashes) expect(sha256Hex(store.get(hash))).toBe(hash)
  })

  it('picks up what the old server added after a rollback', () => {
    const dir = fixtureDir()
    relocateBlobs(dir, DEFAULT_ORG_ID)
    const added = new BlobStore(join(dir, 'blobs')).put(new Uint8Array([9, 9]))
    expect(relocateBlobs(dir, DEFAULT_ORG_ID)).toMatchObject({ linked: 1 })
    expect(new BlobStorage(dir).forOrg(DEFAULT_ORG_ID).has(added)).toBe(true)
  })

  it('continues after being stopped halfway', () => {
    const dir = fixtureDir()
    const total = files(join(dir, 'blobs')).length
    let n = 0
    const link = () => {
      if (n++ === 3) failing('EIO')()
      throw Object.assign(new Error('x'), { code: 'EXDEV' })
    }
    expect(() => relocateBlobs(dir, DEFAULT_ORG_ID, { link, free: () => Infinity })).toThrow('EIO')
    const result = relocateBlobs(dir, DEFAULT_ORG_ID)
    expect(result.linked + result.existing).toBe(total)
  })

  it.each(['EXDEV', 'EPERM', 'ENOTSUP'])('copies when the disk cannot link (%s)', async (code) => {
    const { dir, pg, lines, log } = await setup()
    await migrate(pg, '/nonexistent', () => undefined)
    const total = files(join(dir, 'blobs')).length
    await importSqlite(pg, dir, log, { relocate: { link: failing(code), free: () => 1e9 } })
    expect(lines).toContain(`파일: 연결 0개, 복사 ${total}개, 이미 있음 0개`)
    const store = new BlobStorage(dir).forOrg(DEFAULT_ORG_ID)
    for (const hash of files(join(dir, 'blobs'))) expect(sha256Hex(store.get(hash))).toBe(hash)
    expect(files(orgBlobs(dir, DEFAULT_ORG_ID)).filter((f) => f.endsWith('.tmp'))).toEqual([])
  })

  it('stops before copying when there is no space, with PostgreSQL still empty', async () => {
    const { dir, pg, pool, log } = await setup()
    await migrate(pg, '/nonexistent', () => undefined)
    const before = snapshot(dir)
    await expect(importSqlite(pg, dir, log, { relocate: { link: failing('EXDEV'), free: () => 10 } })).rejects.toThrow(/공간이 부족합니다/)
    await expectEmpty(pool)
    expect(snapshot(dir)).toEqual(before)
    // 공간이 생기면 그대로 다시 돌리면 된다.
    await migrate(pg, dir, log)
  })
})

describe('mintage-server', () => {
  const run = async (args: string[], env: Record<string, string>) => {
    const out: string[] = []
    const err: string[] = []
    const code = await runCli(args, env, { out: (l) => void out.push(l), err: (l) => void err.push(l) })
    return { code, out: out.join('\n'), err: err.join('\n') }
  }
  const envOf = (dir: string, url: string) => ({
    AUTH_SECRET: SECRET,
    PUBLIC_URL: 'https://stamp.example.com',
    MINTAGE_DATA_DIR: dir,
    DATABASE_URL: url,
  })

  it('sqlite compare --blobs reads every file and names the broken one', async () => {
    const { db, dir } = await setup()
    const env = envOf(dir, db.ownerUrl)
    expect((await run(['migrate'], env)).code).toBe(0)
    const good = await run(['sqlite', 'compare', '--blobs'], env)
    expect(good, good.err).toMatchObject({ code: 0 })
    expect(good.out).toMatch(/파일 \d+개가 모두 일치합니다/)

    const [first, second] = files(orgBlobs(dir, DEFAULT_ORG_ID)) as [string, string]
    // 하드 링크를 끊고 새 폴더의 것만 망가뜨린다.
    for (const hash of [first, second]) rmSync(pathIn(orgBlobs(dir, DEFAULT_ORG_ID), hash))
    writeFileSync(pathIn(orgBlobs(dir, DEFAULT_ORG_ID), first), 'broken')
    const bad = await run(['sqlite', 'compare', '--blobs'], env)
    expect(bad.code).toBe(1)
    expect(bad.err).toContain(`내용이 다름: ${first}`)
    expect(bad.err).toContain(`없음: ${second}`)
  })

  it.each(['', 'orgs'])('migrate stops before touching the database when the data folder is not writable (%s)', async (inner) => {
    const { db, dir, pool } = await setup('clean', 'roles')
    const target = join(dir, inner)
    if (inner) relocateBlobs(dir, DEFAULT_ORG_ID)
    chmodSync(target, 0o555)
    onTestFinished(() => chmodSync(target, 0o755))
    const result = await run(['migrate'], envOf(dir, db.ownerUrl))
    expect(result.code).toBe(1)
    expect(result.err).toContain(`${target}에 쓸 수 없습니다`)
    expect(result.err).toContain(`sudo chown -R ${process.getuid!()} <폴더>`)
    await expectEmpty(pool)
  })
})
