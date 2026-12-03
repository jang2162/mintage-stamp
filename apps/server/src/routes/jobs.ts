import type { JobsResponse } from '@mintage/core'
import { Hono } from 'hono'
import { apiError, requireScope, type AppEnv } from '../auth.ts'
import * as outputs from '../repo/outputs.ts'
import { existingProject, writeDeps } from './common.ts'

const MAX_WAIT_SECONDS = 60

export function jobRoutes(): Hono<AppEnv> {
  const app = new Hono<AppEnv>()
  app.get('/api/v1/projects/:p/jobs', requireScope('read', 'project'), existingProject, async (c) => {
    const { db, queue } = writeDeps(c)
    const project = c.req.param('p')
    const raw = c.req.query('wait') ?? '0'
    const wait = Number(raw)
    if (!/^\d+(\.\d+)?$/.test(raw) || wait > MAX_WAIT_SECONDS) {
      return apiError(c, 400, 'invalid_request', `wait 는 0 이상 ${MAX_WAIT_SECONDS} 이하의 초여야 한다: ${raw}`)
    }

    const snapshot = (): JobsResponse => {
      const rows = outputs.list(db, project)
      const pending = rows.filter((o) => o.status === 'pending').length
      const failed = rows.filter((o) => o.status === 'failed').map((o) => ({ outputId: o.id, error: o.error ?? '' }))
      return { pending, failed, done: pending === 0 }
    }

    let state = snapshot()
    // 서버가 멈추는 중이면 기다리지 않고 지금 상태를 돌려준다.
    if (wait > 0 && !state.done && !queue.stopping) {
      const deadline = Date.now() + wait * 1000
      await new Promise<void>((resolve) => {
        let off: () => void = () => {}
        let offStop: () => void = () => {}
        let timer: ReturnType<typeof setTimeout> | undefined
        const finish = () => {
          off()
          offStop()
          clearTimeout(timer)
          c.req.raw.signal.removeEventListener('abort', finish)
          resolve()
        }
        const check = () => {
          state = snapshot()
          if (state.done) finish()
        }
        off = queue.onSettled(check)
        offStop = queue.onStop(finish)
        timer = setTimeout(finish, Math.max(0, deadline - Date.now()))
        // 클라이언트가 끊으면 더 기다리지 않는다.
        c.req.raw.signal.addEventListener('abort', finish)
        check()
      })
      state = snapshot()
    }
    return c.json(state)
  })
  return app
}
