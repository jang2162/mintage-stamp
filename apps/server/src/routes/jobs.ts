import type { JobsResponse } from '@mintage/core'
import { Hono } from 'hono'
import { requireScope, type AppEnv } from '../auth.ts'
import { apiError } from '../http/shape.ts'
import * as outputs from '../repo/outputs.ts'
import type { JobQueue } from '../worker.ts'
import { existingProject } from './common.ts'

const MAX_WAIT_SECONDS = 60

/** 작업이 하나 끝나거나, 큐가 멈추거나, 클라이언트가 끊거나, deadline 이 지나면 풀린다. */
function nextChange(queue: JobQueue, signal: AbortSignal, deadline: number): { promise: Promise<void>; cancel: () => void } {
  let done = (): void => {}
  const promise = new Promise<void>((resolve) => (done = resolve))
  const offs = [queue.onSettled(done), queue.onStop(done)]
  const timer = setTimeout(done, Math.max(0, deadline - Date.now()))
  signal.addEventListener('abort', done)
  const cancel = () => {
    for (const off of offs) off()
    clearTimeout(timer)
    signal.removeEventListener('abort', done)
  }
  return { promise, cancel }
}

export function jobRoutes(): Hono<AppEnv> {
  const app = new Hono<AppEnv>()
  app.get('/:p/jobs', requireScope('read', 'project'), existingProject, async (c) => {
    const { queue } = c.get('deps')
    const org = c.get('org')
    const project = c.req.param('p')
    const raw = c.req.query('wait') ?? '0'
    const wait = Number(raw)
    if (!/^\d+(\.\d+)?$/.test(raw) || wait > MAX_WAIT_SECONDS) {
      return apiError(c, 400, 'invalid_request', `wait 는 0 이상 ${MAX_WAIT_SECONDS} 이하의 초여야 한다: ${raw}`)
    }

    const snapshot = async (): Promise<JobsResponse> => {
      const rows = await org.run((t) => outputs.list(t, project))
      const pending = rows.filter((o) => o.status === 'pending').length
      const failed = rows.filter((o) => o.status === 'failed').map((o) => ({ outputId: o.id, error: o.error ?? '' }))
      return { pending, failed, done: pending === 0 }
    }

    const deadline = Date.now() + wait * 1000
    const { signal } = c.req.raw
    // 서버가 멈추는 중이거나 클라이언트가 끊었으면 더 기다리지 않고 지금 상태를 돌려준다.
    const waiting = () => !queue.stopping && !signal.aborted && Date.now() < deadline
    let state: JobsResponse
    for (;;) {
      // 읽는 동안 끝난 작업을 놓치지 않게 읽기 전에 듣기 시작한다. 기다리는 동안에는 DB 연결을 쥐지 않는다.
      const changed = nextChange(queue, signal, deadline)
      try {
        state = await snapshot()
        if (state.done || !waiting()) break
        await changed.promise
        if (!waiting()) {
          state = await snapshot()
          break
        }
      } finally {
        changed.cancel()
      }
    }
    return c.json(state)
  })
  return app
}
