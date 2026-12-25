/** 대기 시간을 넘긴 요청. 라우트가 503 busy 로 바꾼다. */
export class RenderBusyError extends Error {
  constructor(waitMs: number) {
    super(`미리보기 요청이 많습니다: ${waitMs}ms 동안 기다렸습니다`)
    this.name = 'RenderBusyError'
  }
}

/** 한 장이 시간 제한을 넘겼다. 라우트가 504 render_timeout 으로 바꾼다. */
export class RenderTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`미리보기를 ${timeoutMs}ms 안에 만들지 못했습니다`)
    this.name = 'RenderTimeoutError'
  }
}

export type Delay = (ms: number) => Promise<void>

// 기다리는 타이머가 프로세스 종료를 붙잡지 않게 한다.
const realDelay: Delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms).unref())

export type RenderLimiterOptions = { concurrency?: number; waitMs?: number; timeoutMs?: number; delay?: Delay }

/**
 * 미리보기 렌더의 서버 보호: 동시에 concurrency 개까지, 넘치면 waitMs 까지 차례를 기다리고, 한 장은 timeoutMs 까지.
 * 시간을 넘긴 렌더는 호출자에게 바로 실패를 돌려주지만 칸은 실제 작업이 끝날 때 비운다 — 그리기는 중간에 멈출 수 없어서,
 * 칸을 먼저 비우면 끝나지 않은 렌더 위에 새 렌더가 계속 쌓인다.
 */
export class RenderLimiter {
  readonly #concurrency: number
  readonly #waitMs: number
  readonly #timeoutMs: number
  readonly #delay: Delay
  #active = 0
  readonly #waiters: (() => void)[] = []

  constructor(opts: RenderLimiterOptions = {}) {
    this.#concurrency = opts.concurrency ?? 2
    this.#waitMs = opts.waitMs ?? 5_000
    this.#timeoutMs = opts.timeoutMs ?? 10_000
    this.#delay = opts.delay ?? realDelay
  }

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.#active < this.#concurrency) this.#active++
    else await this.#wait()
    const work = Promise.resolve().then(task)
    const release = () => this.#release()
    work.then(release, release)
    const timeout = this.#delay(this.#timeoutMs).then((): never => {
      throw new RenderTimeoutError(this.#timeoutMs)
    })
    return Promise.race([work, timeout])
  }

  /** 칸이 비면 넘겨받는다(#active 는 그대로 이어진다). 대기 시간이 먼저 끝나면 줄에서 빠지고 RenderBusyError. */
  #wait(): Promise<void> {
    return new Promise((resolve, reject) => {
      const grant = () => resolve()
      this.#waiters.push(grant)
      void this.#delay(this.#waitMs).then(() => {
        const i = this.#waiters.indexOf(grant)
        if (i < 0) return
        this.#waiters.splice(i, 1)
        reject(new RenderBusyError(this.#waitMs))
      })
    })
  }

  #release(): void {
    const next = this.#waiters.shift()
    if (next) next()
    else this.#active--
  }
}
