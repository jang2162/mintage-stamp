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
  #timer: ReturnType<typeof setInterval> | undefined
  #idleWaiters: (() => void)[] = []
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
    this.#started = true
    this.#timer = setInterval(() => this.#pump(), IDLE_WAKE_MS)
    this.#timer.unref()
    this.#pump()
  }

  /** 새 작업을 꺼내지 않고, 도는 작업이 끝날 때까지 기다린다. */
  async stop(): Promise<void> {
    this.#started = false
    if (this.#timer) clearInterval(this.#timer)
    this.#timer = undefined
    await Promise.all(this.#running)
    this.#notifyIdle()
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
    while (this.#started && this.#running.size < this.#deps.concurrency) {
      const job = jobs.claimNext(this.#deps.db)
      if (!job) break
      const p: Promise<void> = this.#run(job).finally(() => {
        this.#running.delete(p)
        this.#pump()
        this.#notifyIdle()
      })
      this.#running.add(p)
    }
  }

  #notifyIdle(): void {
    if (this.#running.size > 0) return
    const waiters = this.#idleWaiters
    this.#idleWaiters = []
    for (const w of waiters) w()
  }

  async #run(job: JobRow): Promise<void> {
    const { db, blobs } = this.#deps
    const out = outputs.get(db, job.project, job.outputId)
    if (!out || out.fingerprint !== job.fingerprint) {
      jobs.finishIf(db, job.id, 'running', 'superseded')
      return
    }
    const expanded = JSON.parse(out.expandedJson) as ExpandedOutput
    let stored: OutputFile[]
    try {
      const files = await this.#generate(expanded, await this.#context(job.project, expanded))
      stored = files.map((f) => ({ path: f.name, hash: blobs.put(f.bytes), contentType: f.contentType, size: f.bytes.length }))
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e)
      this.#settle(job, (current) => {
        outputs.upsert(db, { ...current, status: 'failed', error: message })
        jobs.finishIf(db, job.id, 'running', 'failed', message)
      })
      return
    }
    this.#settle(job, (current) => {
      outputs.upsert(db, { ...current, status: 'done', filesJson: JSON.stringify(stored), error: null })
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
