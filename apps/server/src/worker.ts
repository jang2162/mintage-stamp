import { generateOutput } from '@mintage/core'
import type { ExpandedOutput, FontSet, GenerateContext, GeneratedFile, OutputFile } from '@mintage/core'
import type { BlobStore } from './blobs.ts'
import type { Db } from './db.ts'
import { inTransaction, loadFontSet, loadProjectTemplates } from './reconcile.ts'
import * as fontsRepo from './repo/fonts.ts'
import * as jobs from './repo/jobs.ts'
import type { JobRow } from './repo/jobs.ts'
import * as outputs from './repo/outputs.ts'

/** 쉬는 동안 kick 이 없어도 이 간격으로 한 번씩 큐를 본다. */
const IDLE_WAKE_MS = 5_000

export type JobQueueDeps = {
  db: Db
  blobs: BlobStore
  concurrency: number
  /** 테스트에서 생성을 늦추거나 바꿔 끼울 때만 준다. */
  generate?: (out: ExpandedOutput, ctx: GenerateContext) => Promise<GeneratedFile[]>
}

export class JobQueue {
  readonly #deps: JobQueueDeps
  readonly #generate: NonNullable<JobQueueDeps['generate']>
  readonly #running = new Set<Promise<void>>()
  #started = false
  #stopping = false
  #timer: ReturnType<typeof setInterval> | undefined
  #idleWaiters: (() => void)[] = []
  readonly #settledListeners = new Set<() => void>()
  readonly #stopListeners = new Set<() => void>()
  #fonts: { key: string; set: Promise<FontSet> } | undefined

  constructor(deps: JobQueueDeps) {
    if (!Number.isInteger(deps.concurrency) || deps.concurrency < 1)
      throw new Error(`작업 동시성은 1 이상의 정수여야 한다: ${deps.concurrency}`)
    this.#deps = deps
    this.#generate = deps.generate ?? generateOutput
  }

  /** 이전 프로세스가 들고 있던 running 을 queued 로 되돌리고 돌기 시작한다. */
  start(): void {
    if (this.#started) return
    jobs.requeueRunning(this.#deps.db)
    this.#stopping = false
    this.#started = true
    this.#timer = setInterval(() => this.#pump(), IDLE_WAKE_MS)
    this.#timer.unref()
    this.#pump()
  }

  /** 새 작업을 꺼내지 않고, 도는 작업이 끝날 때까지 기다린다. */
  async stop(): Promise<void> {
    this.#started = false
    this.#stopping = true
    // 기다리는 쪽(jobs?wait)을 먼저 풀어 준다 — 종료가 장기 대기에 묶이지 않게.
    this.#emit(this.#stopListeners, 'onStop')
    if (this.#timer) clearInterval(this.#timer)
    this.#timer = undefined
    await Promise.all(this.#running)
    this.#notifyIdle()
  }

  /** 작업이 하나 끝날 때마다 불린다(성공·실패·대체 모두). 돌려준 함수로 해제한다. */
  onSettled(listener: () => void): () => void {
    this.#settledListeners.add(listener)
    return () => this.#settledListeners.delete(listener)
  }

  /** stop() 이 불렸는가. 멈춘 큐를 두고는 끝나기를 기다리지 않는다. */
  get stopping(): boolean {
    return this.#stopping
  }

  /** stop() 이 불리는 순간 한 번 불린다. 돌려준 함수로 해제한다. */
  onStop(listener: () => void): () => void {
    this.#stopListeners.add(listener)
    return () => this.#stopListeners.delete(listener)
  }

  /** 새 작업이 들어왔음을 알린다. */
  kick(): void {
    this.#pump()
  }

  /** 큐가 비고 도는 작업이 없을 때까지 기다린다(테스트용). */
  drain(): Promise<void> {
    return new Promise((resolve) => {
      this.#idleWaiters.push(resolve)
      this.#pump()
      this.#notifyIdle()
    })
  }

  #pump(): void {
    try {
      while (this.#started && this.#running.size < this.#deps.concurrency) {
        const job = jobs.claimNext(this.#deps.db)
        if (!job) break
        const p: Promise<void> = this.#run(job).finally(() => {
          this.#running.delete(p)
          this.#pump()
          this.#notifyIdle()
          this.#emit(this.#settledListeners, 'onSettled')
        })
        this.#running.add(p)
      }
    } catch (e) {
      // 꺼내기 자체가 실패해도(DB 오류) 프로세스를 죽이지 않는다. 다음 kick·타이머에 다시 본다.
      console.error('[worker] 작업을 꺼내지 못했다', e)
    }
  }

  /** 리스너의 예외는 큐에 닿지 않게 여기서 삼키고 남긴다. */
  #emit(listeners: Set<() => void>, name: string): void {
    for (const l of listeners) {
      try {
        l()
      } catch (e) {
        console.error(`[worker] ${name} 리스너가 실패했다`, e)
      }
    }
  }

  #notifyIdle(): void {
    if (this.#running.size > 0) return
    const waiters = this.#idleWaiters
    this.#idleWaiters = []
    for (const w of waiters) w()
  }

  /**
   * 어떤 경로로도 거부하지 않는다. #pump 는 finally 만 붙이므로 여기서 새는 예외는 처리되지 않은 거부가 되어 서버를 죽인다.
   * 작업의 실패는 그 작업을 failed 로 닫고, 그 기록마저 실패하면(DB 오류) 남기기만 하고 다음 작업으로 간다 — 작업은 running 으로 남아 재시작 때 다시 돈다.
   */
  async #run(job: JobRow): Promise<void> {
    try {
      await this.#execute(job)
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e)
      try {
        this.#settle(job, (current) => {
          outputs.upsert(this.#deps.db, { ...current, status: 'failed', error: message })
          jobs.finishIf(this.#deps.db, job.id, 'running', 'failed', message)
        })
      } catch (recordError) {
        console.error(`[worker] 작업 ${job.id} 의 실패를 기록하지 못했다`, { cause: e, recordError })
      }
    }
  }

  async #execute(job: JobRow): Promise<void> {
    const { db, blobs } = this.#deps
    const out = outputs.get(db, job.project, job.outputId)
    if (!out || out.fingerprint !== job.fingerprint) {
      jobs.finishIf(db, job.id, 'running', 'superseded')
      return
    }
    const expanded = JSON.parse(out.expandedJson) as ExpandedOutput
    const files = await this.#generate(expanded, await this.#context(job.project, expanded))
    const stored: OutputFile[] = files.map((f) => ({
      name: f.name,
      hash: blobs.put(f.bytes),
      contentType: f.contentType,
      size: f.bytes.length,
    }))
    this.#settle(job, (current) => {
      outputs.upsert(db, { ...current, status: 'done', filesJson: JSON.stringify(stored), filesFingerprint: job.fingerprint, error: null })
      jobs.finishIf(db, job.id, 'running', 'done')
    })
  }

  /**
   * 생성이 도는 동안 재조정이 지문을 바꿨을 수 있다(재조정은 running 작업을 건드리지 않는다).
   * 산출물 지문이 여전히 작업 지문과 같을 때만 결과를 쓰고, 아니면 결과를 버리고 superseded 로 닫는다.
   */
  #settle(job: JobRow, apply: (current: outputs.OutputRow) => void): void {
    const { db } = this.#deps
    inTransaction(db, () => {
      const current = outputs.get(db, job.project, job.outputId)
      if (current && current.fingerprint === job.fingerprint && jobs.get(db, job.id)?.status === 'running') apply(current)
      else jobs.finishIf(db, job.id, 'running', 'superseded')
    })
  }

  async #context(project: string, out: ExpandedOutput): Promise<GenerateContext> {
    const { db, blobs } = this.#deps
    const loaded = loadProjectTemplates(db, blobs, project)
    // 읽지 못한 템플릿은 「알 수 없는 템플릿」 대신 실제 원인으로 실패시킨다.
    const cause = out.templateId !== null ? loaded.errors[out.templateId] : undefined
    if (cause !== undefined) throw new Error(`템플릿을 읽을 수 없음: ${out.templateId}: ${cause}`)
    return { loadBlob: async (hash) => blobs.get(hash), fonts: await this.#fontSet(), templates: loaded.templates }
  }

  /** 등록 폰트 해시가 같으면 이전 FontSet 을 다시 쓴다. */
  #fontSet(): Promise<FontSet> {
    const { db, blobs } = this.#deps
    const key = JSON.stringify(fontsRepo.list(db))
    if (this.#fonts?.key !== key) {
      const set = loadFontSet(db, blobs).then((r) => r.fonts)
      // 실패한 적재는 캐시에 남기지 않는다.
      set.catch(() => {
        if (this.#fonts?.set === set) this.#fonts = undefined
      })
      this.#fonts = { key, set }
    }
    return this.#fonts.set
  }
}
