import type { PoolClient } from 'pg'
import type { Pg } from './pg/client.ts'
import { log } from './log.ts'

/** 서버 하나만 작업을 돌린다는 표시. 바꾸지 않는다. 바꾸면 새 버전과 옛 버전이 함께 돌 수 있다. */
const SERVER_LOCK_KEY = 57020261226
const CHECK_MS = 5_000

/**
 * 한 DB 에 서버가 하나만 돌게 하는 잠금. 연결 하나를 쥐고 있으며, 프로세스가 죽으면 저절로 풀린다.
 *
 * 두 서버가 함께 돌면 서로의 작업을 끊긴 것으로 보고 되돌리고, 조직 폴더를 함께 쓰게 된다.
 * 도중에 연결이 끊기면 `held` 가 거짓이 되고 다시 잡을 때까지 시도한다. 그동안 새 작업을 꺼내지 않는다.
 */
export class ServerLock {
  readonly #pg: Pg
  #client: PoolClient | undefined
  #timer: ReturnType<typeof setTimeout> | undefined
  #checking: Promise<void> = Promise.resolve()
  #released = false

  constructor(pg: Pg) {
    this.#pg = pg
  }

  get held(): boolean {
    return this.#client !== undefined
  }

  /** 앞 서버가 끝나기를 waitMs 까지 기다린다. 못 잡으면 던진다. */
  async acquire(waitMs = 60_000): Promise<void> {
    const deadline = Date.now() + waitMs
    let told = false
    while (!(await this.#tryLock())) {
      if (Date.now() >= deadline) {
        throw new Error('서버를 시작하지 못했습니다. 같은 DB를 쓰는 서버가 이미 실행 중입니다. 그 서버를 중지하고 다시 시작하세요.')
      }
      if (!told) log.info('[server] 이전 서버가 종료되기를 기다립니다')
      told = true
      await new Promise((r) => setTimeout(r, Math.min(500, waitMs)))
    }
    this.#schedule()
  }

  async release(): Promise<void> {
    this.#released = true
    clearTimeout(this.#timer)
    await this.#checking
    const client = this.#client
    this.#client = undefined
    // 연결을 닫으면 잠금도 풀린다. 풀에 돌려주면 잠금이 남는다.
    client?.release(true)
  }

  async #tryLock(): Promise<boolean> {
    const client = await this.#pg.pool.connect()
    try {
      const { rows } = await client.query<{ ok: boolean }>('SELECT pg_try_advisory_lock($1) AS ok', [SERVER_LOCK_KEY])
      if (rows[0]?.ok) {
        // 듣는 쪽이 없으면 쥐고 있는 연결의 오류가 프로세스를 죽인다.
        client.on('error', () => this.#lose(client))
        this.#client = client
        return true
      }
      client.release()
      return false
    } catch (e) {
      client.release(true)
      throw e
    }
  }

  #schedule(): void {
    this.#timer = setTimeout(() => {
      this.#checking = this.#check().finally(() => {
        if (!this.#released) this.#schedule()
      })
    }, CHECK_MS)
    this.#timer.unref()
  }

  #lose(client: PoolClient): void {
    if (this.#client !== client) return
    log.error('[server] 서버 잠금의 DB 연결이 끊겼습니다. 다시 잡을 때까지 새 작업을 시작하지 않습니다')
    this.#client = undefined
    client.release(true)
  }

  async #check(): Promise<void> {
    const client = this.#client
    if (client) {
      try {
        await client.query('SELECT 1')
        return
      } catch {
        this.#lose(client)
      }
    }
    try {
      if (await this.#tryLock()) log.info('[server] 서버 잠금을 다시 잡았습니다')
    } catch {
      // DB 가 아직 돌아오지 않았다. 다음 차례에 다시 해 본다.
    }
  }
}
