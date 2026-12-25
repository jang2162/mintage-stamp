import { createHash } from 'node:crypto'
import { copyFileSync, cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { onTestFinished } from 'vitest'

const FIXTURE = join(import.meta.dirname, 'fixtures/0.1.0')

/** 0.1.0 의 데이터 폴더를 복사해 준다. `killed` 는 생성 도중에 꺼져 마지막 저장이 `-wal` 에만 있는 것이다. */
export function fixtureDir(variant: 'clean' | 'killed' = 'clean'): string {
  const dir = mkdtempSync(join(tmpdir(), 'mintage-fixture-'))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  for (const suffix of ['', '-wal']) {
    const from = join(FIXTURE, variant, `mintage.sqlite${suffix}`)
    if (existsSync(from)) copyFileSync(from, join(dir, `mintage.sqlite${suffix}`))
  }
  cpSync(join(FIXTURE, 'blobs'), join(dir, 'blobs'), { recursive: true })
  return dir
}

/** 폴더의 모든 파일과 내용의 해시. 원본이 그대로인지 볼 때 쓴다. */
export function snapshot(dir: string): Record<string, string> {
  const files = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
  return Object.fromEntries(
    files
      .map((e) => join(e.parentPath, e.name))
      .sort()
      .map((path) => [relative(dir, path), createHash('sha256').update(readFileSync(path)).digest('hex')]),
  )
}

/** 옮기기가 새로 만드는 `orgs/` 를 뺀 나머지. 원본은 하나도 달라지지 않아야 한다. */
export const withoutOrgs = (files: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(files).filter(([path]) => !path.startsWith('orgs/')))

/** 데이터 폴더의 SQLite 를 고친다. 외래 키 검사를 꺼서 어긋난 자료도 만들 수 있다. */
export function editSqlite(dir: string, ...statements: string[]): void {
  const db = new DatabaseSync(join(dir, 'mintage.sqlite'), { enableForeignKeyConstraints: false })
  for (const s of statements) db.exec(s)
  db.close()
}

/** 사본을 열어 읽는다. 원본의 `-wal` 을 건드리지 않는다. */
export function readSqlite<T>(dir: string, read: (db: DatabaseSync) => T): T {
  const copy = mkdtempSync(join(tmpdir(), 'mintage-read-'))
  for (const suffix of ['', '-wal']) {
    if (existsSync(join(dir, `mintage.sqlite${suffix}`))) copyFileSync(join(dir, `mintage.sqlite${suffix}`), join(copy, `m${suffix}`))
  }
  const db = new DatabaseSync(join(copy, 'm'))
  try {
    return read(db)
  } finally {
    db.close()
    rmSync(copy, { recursive: true, force: true })
  }
}
