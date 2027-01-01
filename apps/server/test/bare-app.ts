import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import pg from 'pg'
import type { Auth } from '@sillplate/auth'
import { createApp } from '../src/app.ts'
import { BlobStorage } from '../src/blobs.ts'
import type { Config } from '../src/config.ts'
import type { Db } from '../src/db.ts'
import type { Pg } from '../src/pg/client.ts'
import { createLogin } from '../src/login.ts'
import { JobQueue } from '../src/worker.ts'

/** 건드리면 던지는 DB. DB 없이 답해야 하는 주소(화면, 안내, 상태)의 시험에 쓴다. */
const untouched = new Proxy({} as Db, {
  get: (_, key) => {
    if (key === 'readiness') return []
    throw new Error(`이 시험의 주소는 DB 를 쓰지 않아야 한다: ${String(key)}`)
  },
})

const untouchedPg = { db: untouched } as unknown as Pg

/** 첫 설정을 마쳤고 아무도 로그인하지 않은 서버의 로그인. DB 를 쓰지 않는다. 주소의 목록만 진짜다. */
const nobody = (config: Config): Auth => ({
  // 풀은 질의를 보내기 전에는 연결하지 않는다.
  ...createLogin(config, { ...untouchedPg, pool: new pg.Pool() }),
  gate: async () => undefined,
  authenticate: async () => ({ value: null, cookies: [] }),
  publicConfig: async () => ({
    auth: { setup: { required: false as const }, methods: ['password'], secondFactors: [], singleAccount: false },
  }),
})

/** 작업을 돌리지 않는 앱. db 를 주지 않으면 로그인도 가짜다. */
export function bareApp(config: Config, db: Db = untouched): ReturnType<typeof createApp> {
  const blobs = new BlobStorage(mkdtempSync(join(tmpdir(), 'mintage-bare-')))
  const auth = db === untouched ? nobody(config) : undefined
  return createApp({ config, db, blobs, auth, queue: new JobQueue({ db, blobs, concurrency: 1 }) })
}
