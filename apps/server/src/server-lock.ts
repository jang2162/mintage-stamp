import { acquireServerLock, ServerLockedError } from '@sillplate/db/lock'
import type { ServerLock } from '@sillplate/db/lock'
import type { Pg } from './pg/client.ts'
import { log } from './log.ts'

export type { ServerLock }

/** 서버 하나만 작업을 돌린다는 표시. 바꾸지 않는다. 바꾸면 새 버전과 옛 버전이 함께 돌 수 있다. */
const SERVER_LOCK_KEY = 57020261226

/**
 * 한 DB 에 서버가 하나만 돌게 하는 잠금. 앞 서버가 끝나기를 waitMs 까지 기다리고, 못 잡으면 던진다.
 *
 * 두 서버가 함께 돌면 서로의 작업을 끊긴 것으로 보고 되돌리고, 조직 폴더를 함께 쓰게 된다.
 * 도중에 연결이 끊기면 `held` 가 거짓이 되고 다시 잡을 때까지 시도한다. 그동안 새 작업을 꺼내지 않는다.
 */
export async function lockServer({ pool }: Pg, waitMs?: number): Promise<ServerLock> {
  // 잠금은 기다린다는 것을 알려 주지 않는다. 바로 잡히면 남기지 않는다.
  const waiting = setTimeout(() => log.info('[server] 이전 서버가 종료되기를 기다립니다'), 1_000)
  try {
    return await acquireServerLock(pool, {
      key: SERVER_LOCK_KEY,
      waitMs,
      onLost: () => log.error('[server] 서버 잠금의 DB 연결이 끊겼습니다. 다시 잡을 때까지 새 작업을 시작하지 않습니다'),
      onRegained: () => log.info('[server] 서버 잠금을 다시 잡았습니다'),
    })
  } catch (e) {
    if (!(e instanceof ServerLockedError)) throw e
    throw new Error('서버를 시작하지 못했습니다. 같은 DB를 쓰는 서버가 이미 실행 중입니다. 그 서버를 중지하고 다시 시작하세요.', {
      cause: e,
    })
  } finally {
    clearTimeout(waiting)
  }
}
