import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'

export type Db = DatabaseSync

export const SCHEMA_VERSION = 1

const schema = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8')

export function openDb(path: string): Db {
  const db = new DatabaseSync(path)
  db.exec('PRAGMA journal_mode=WAL')
  db.exec('PRAGMA foreign_keys=ON')
  const { user_version: current } = db.prepare('PRAGMA user_version').get() as { user_version: number }
  if (current > SCHEMA_VERSION) {
    db.close()
    throw new Error(`데이터베이스 판(${current})이 이 서버가 아는 판(${SCHEMA_VERSION})보다 새롭다`)
  }
  if (current < 1) {
    db.exec('BEGIN')
    try {
      db.exec(schema)
      db.exec(`PRAGMA user_version=${SCHEMA_VERSION}`)
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      db.close()
      throw e
    }
  }
  return db
}
