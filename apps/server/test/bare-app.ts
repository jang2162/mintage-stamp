import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp } from '../src/app.ts'
import { BlobStorage } from '../src/blobs.ts'
import type { Config } from '../src/config.ts'
import type { Db } from '../src/db.ts'
import { JobQueue } from '../src/worker.ts'

/** 건드리면 던지는 DB. DB 없이 답해야 하는 주소(화면, 안내, 상태)의 시험에 쓴다. */
const untouched = new Proxy({} as Db, {
  get: (_, key) => {
    if (key === 'readiness') return []
    throw new Error(`이 시험의 주소는 DB 를 쓰지 않아야 한다: ${String(key)}`)
  },
})

/** 작업을 돌리지 않는 앱. */
export function bareApp(config: Config, db: Db = untouched): ReturnType<typeof createApp> {
  const blobs = new BlobStorage(mkdtempSync(join(tmpdir(), 'mintage-bare-')))
  return createApp({ config, db, blobs, queue: new JobQueue({ db, blobs, concurrency: 1 }) })
}
