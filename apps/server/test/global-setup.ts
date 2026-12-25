import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { startPostgres } from '@sillplate/testing'
import pg from 'pg'
import type { TestProject } from 'vitest/node'
import { openPgForMigration } from '../src/pg/client.ts'
import { migrate } from '../src/pg/migrate.ts'

export type TestPg = {
  /** 슈퍼유저 주소. */
  adminUrl: string
  /** 마이그레이션을 마친 본. 시험마다 이것을 복제한다. */
  templates: { roles: string; single: string }
  /** 슈퍼유저가 아닌 서버 전용 로그인. 비밀번호는 이름과 같다. */
  appRole: string
  /** 역할을 만들 수 없는 관리형 DB 를 흉내 내는 로그인. single 모드가 된다. */
  singleRole: string
}

declare module 'vitest' {
  export interface ProvidedContext {
    pg: TestPg
  }
}

/** Colima 처럼 기본 소켓이 없는 환경에서 Testcontainers 가 Docker 를 찾게 한다. */
function findDocker(): void {
  if (process.env.DOCKER_HOST || existsSync('/var/run/docker.sock')) return
  const host = execFileSync('docker', ['context', 'inspect', '-f', '{{.Endpoints.docker.Host}}'], { encoding: 'utf8' }).trim()
  process.env.DOCKER_HOST = host
  process.env.TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE ??= '/var/run/docker.sock'
}

const at = (url: string, database: string, login?: string): string => {
  const next = new URL(url)
  next.pathname = `/${database}`
  if (login) next.username = next.password = login
  return next.toString()
}

async function run(url: string, statements: string[]): Promise<void> {
  const client = new pg.Client({ connectionString: url })
  await client.connect()
  try {
    for (const s of statements) await client.query(s)
  } finally {
    await client.end()
  }
}

/** 시험 전체에서 한 번 돈다. `TEST_DATABASE_URL`(슈퍼유저)이 있으면 컨테이너를 띄우지 않고 그 서버를 쓴다. */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const given = process.env.TEST_DATABASE_URL
  if (given) return prepare(project, given)
  findDocker()
  const server = await startPostgres()
  try {
    // 버릴 컨테이너라 디스크에 내려쓰기를 기다리지 않는다. 시험마다 DB 를 만들고 지우는 시간이 크게 준다.
    await run(server.url, ['ALTER SYSTEM SET fsync = off', 'ALTER SYSTEM SET full_page_writes = off', 'SELECT pg_reload_conf()'])
    await prepare(project, server.url)
  } catch (e) {
    await server.stop()
    throw e
  }
  return () => server.stop()
}

/** 로그인과 본 DB 를 만든다. 돌려준 함수는 이 실행이 만든 것만 치운다. */
async function prepare(project: TestProject, adminUrl: string): Promise<() => Promise<void>> {
  const id = randomBytes(4).toString('hex')
  const appRole = `mt_${id}_app`
  const singleRole = `mt_${id}_single`
  const templates = { roles: `mt_${id}_roles`, single: `mt_${id}_tpl_single` }

  const migrated = async (url: string): Promise<void> => {
    const handle = openPgForMigration({ DATABASE_URL: url, DATABASE_POOL_MAX: 2, MIGRATE_ON_START: false, dataDir: '/nonexistent' })
    try {
      await migrate(handle, '/nonexistent', () => undefined)
    } finally {
      await handle.close()
    }
  }

  await run(adminUrl, [
    `CREATE ROLE ${appRole} LOGIN PASSWORD '${appRole}'`,
    `CREATE ROLE ${singleRole} LOGIN PASSWORD '${singleRole}'`,
    `CREATE DATABASE ${templates.roles}`,
    `CREATE DATABASE ${templates.single} OWNER ${singleRole}`,
  ])
  await migrated(at(adminUrl, templates.roles))
  await migrated(at(adminUrl, templates.single, singleRole))
  // 운영자가 배포 문서대로 앱 전용 로그인에 줄 권한과 같다.
  await run(at(adminUrl, templates.roles), [
    `SELECT core.grant_app_login('${appRole}')`,
    `GRANT SELECT ON public.kysely_migration, public.sqlite_import TO ${appRole}`,
    `GRANT SELECT, INSERT, UPDATE, DELETE ON public.sessions, public.meta TO ${appRole}`,
  ])
  project.provide('pg', { adminUrl, templates, appRole, singleRole })

  return async () => {
    const client = new pg.Client({ connectionString: adminUrl })
    await client.connect()
    const { rows } = await client.query<{ datname: string }>('SELECT datname FROM pg_database WHERE starts_with(datname, $1)', [
      `mt_${id}_`,
    ])
    for (const { datname } of rows) await client.query(`DROP DATABASE ${datname} WITH (FORCE)`)
    await client.query(`DROP ROLE ${appRole}`)
    await client.query(`DROP ROLE ${singleRole}`)
    await client.end()
  }
}
