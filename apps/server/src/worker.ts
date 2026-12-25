import { generateOutput } from '@mintage/core'
import type { ExpandedOutput, GenerateContext, GeneratedFile, OutputFile } from '@mintage/core'
import type { BlobStorage } from './blobs.ts'
import type { Org } from './auth.ts'
import type { Db } from './db.ts'
import { loadProjectTemplates } from './reconcile.ts'
import { generateContext } from './render-input.ts'
import * as jobs from './repo/jobs.ts'
import { lockProject } from './repo/locks.ts'
import * as outputs from './repo/outputs.ts'
import { claimNextJob, requeueOrphanJobs } from './system.ts'
import type { ClaimedJob } from './system.ts'
import type { OrgTx } from './tenant.ts'
import { log } from './log.ts'

/** 쉬는 동안 kick 이 없어도 이 간격으로 한 번씩 큐를 본다. */
const IDLE_WAKE_MS = 5_000
/** 결과를 남기지 못한 작업을 다시 돌리기까지. 기록이 늘 실패하는 작업이 쉬지 않고 도는 것을 막는다. */
const ORPHAN_MS = 60_000

export type JobQueueDeps = {
  db: Db
  blobs: BlobStorage
  concurrency: number
  /** 거짓이면 새 작업을 꺼내지 않는다. 서버 잠금을 잃은 동안이 그렇다. */
  mayRun?: () => boolean
  /** 테스트에서 생성을 늦추거나 바꿔 끼울 때만 준다. */
  generate?: (out: ExpandedOutput, ctx: GenerateContext) => Promise<GeneratedFile[]>
}

/**
 * 생성 작업의 줄. DB 의 `jobs` 가 줄이고, 이 클래스는 꺼내 돌리기만 한다. 서버 프로세스가 하나일 때만 맞다(`ServerLock`).
 * core 의 작업 큐가 나오면 그것으로 바꾼다.
 */
export class JobQueue {
  readonly #deps: JobQueueDeps
  readonly #generate: NonNullable<JobQueueDeps['generate']>
  /** 도는 작업의 id → 끝나면 풀리는 약속. */
  readonly #running = new Map<number, Promise<void>>()
  /** 줄을 보는 일은 한 번에 하나만 돈다. 도는 동안 부르면 한 번 더 본다. */
  #filling: Promise<void> | undefined
  #again = false
  #checkOrphans = false
  #started = false
  #stopping = false
  #timer: ReturnType<typeof setInterval> | undefined
  #idleWaiters: (() => void)[] = []
  readonly #settledListeners = new Set<() => void>()
  readonly #stopListeners = new Set<() => void>()

  constructor(deps: JobQueueDeps) {
    if (!Number.isInteger(deps.concurrency) || deps.concurrency < 1)
      throw new Error(`작업 동시성은 1 이상의 정수여야 한다: ${deps.concurrency}`)
    this.#deps = deps
    this.#generate = deps.generate ?? generateOutput
  }

  /** 이전 프로세스가 들고 있던 running 을 queued 로 되돌리고 돌기 시작한다. 서버 잠금을 잡은 뒤에 부른다. */
  async start(): Promise<void> {
    if (this.#started) return
    await requeueOrphanJobs(this.#deps.db.pg, this.#deps.db.mode, [])
    this.#stopping = false
    this.#started = true
    this.#timer = setInterval(() => {
      this.#checkOrphans = true
      this.#pump()
    }, IDLE_WAKE_MS)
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
    // 꺼내던 중이면 그 작업까지 기다린다.
    await this.#filling
    await Promise.all(this.#running.values())
    await this.#filling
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
    })
  }

  #pump(): void {
    this.#again = true
    this.#filling ??= this.#fill().finally(() => {
      this.#filling = undefined
      this.#notifyIdle()
    })
  }

  /** 자리가 있는 동안 작업을 꺼내 돌린다. 던지지 않는다. */
  async #fill(): Promise<void> {
    const { db, concurrency, mayRun = () => true } = this.#deps
    while (this.#again) {
      this.#again = false
      try {
        if (this.#checkOrphans && this.#started && mayRun()) {
          this.#checkOrphans = false
          const before = new Date(Date.now() - ORPHAN_MS)
          const n = await requeueOrphanJobs(db.pg, db.mode, [...this.#running.keys()], before)
          if (n > 0) log.info(`[worker] 결과를 저장하지 못한 작업 ${n}개를 다시 실행합니다`)
        }
        while (this.#started && this.#running.size < concurrency && mayRun()) {
          const job = await claimNextJob(db.pg, db.mode)
          if (!job) break
          this.#launch(job)
        }
      } catch (e) {
        // 꺼내기 자체가 실패해도(DB 오류) 프로세스를 죽이지 않는다. 다음 kick·타이머에 다시 본다.
        log.error('[worker] 작업을 가져오지 못했습니다', e)
      }
    }
  }

  #launch(job: ClaimedJob): void {
    const done = this.#run(job).finally(() => {
      this.#running.delete(job.id)
      this.#emit(this.#settledListeners, 'onSettled')
      this.#pump()
    })
    this.#running.set(job.id, done)
  }

  /** 리스너의 예외는 큐에 닿지 않게 여기서 삼키고 남긴다. */
  #emit(listeners: Set<() => void>, name: string): void {
    for (const l of listeners) {
      try {
        l()
      } catch (e) {
        log.error(`[worker] ${name} 리스너가 실패했습니다`, e)
      }
    }
  }

  #notifyIdle(): void {
    if (this.#running.size > 0 || this.#again) return
    const waiters = this.#idleWaiters
    this.#idleWaiters = []
    for (const w of waiters) w()
  }

  /**
   * 어떤 경로로도 거부하지 않는다. #pump 는 finally 만 붙이므로 여기서 새는 예외는 처리되지 않은 거부가 되어 서버를 죽인다.
   * 작업의 실패는 그 작업을 failed 로 닫고, 그 기록마저 실패하면(DB 오류) 남기기만 하고 다음 작업으로 간다 — 작업은 running 으로 남아 1분 뒤나 재시작 때 다시 돈다.
   */
  async #run(job: ClaimedJob): Promise<void> {
    const { db, blobs } = this.#deps
    const org: Org = { ...db.tenant(job.orgId), blobs: blobs.forOrg(job.orgId) }
    try {
      await this.#execute(org, job)
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e)
      try {
        await this.#settle(org, job, async (t, current) => {
          await outputs.upsert(t, { ...current, status: 'failed', error: message })
          await jobs.finishIf(t, job.id, 'running', 'failed', message)
        })
      } catch (recordError) {
        log.error(`[worker] 작업 ${job.id}의 실패를 기록하지 못했습니다`, { cause: e, recordError })
      }
    }
  }

  async #execute(org: Org, job: ClaimedJob): Promise<void> {
    const out = await org.run(async (t) => {
      const found = await outputs.get(t, job.project, job.outputId)
      if (found?.fingerprint === job.fingerprint) return found
      await jobs.finishIf(t, job.id, 'running', 'superseded')
      return undefined
    })
    if (!out) return
    const expanded = JSON.parse(out.expandedJson) as ExpandedOutput
    // 만드는 동안에는 DB 연결을 쥐지 않는다.
    const files = await this.#generate(expanded, await this.#context(org, job.project, expanded))
    const stored: OutputFile[] = files.map((f) => ({
      name: f.name,
      hash: org.blobs.put(f.bytes),
      contentType: f.contentType,
      size: f.bytes.length,
    }))
    await this.#settle(org, job, async (t, current) => {
      const filesJson = JSON.stringify(stored)
      await outputs.upsert(t, { ...current, status: 'done', filesJson, filesFingerprint: job.fingerprint, error: null })
      await jobs.finishIf(t, job.id, 'running', 'done')
    })
  }

  /**
   * 생성이 도는 동안 재조정이 지문을 바꿨을 수 있다(재조정은 running 작업을 건드리지 않는다).
   * 산출물 지문이 여전히 작업 지문과 같고 이 작업이 아직 이번 시도일 때만 결과를 쓰고, 아니면 결과를 버리고 superseded 로 닫는다.
   */
  async #settle(org: Org, job: ClaimedJob, apply: (t: OrgTx, current: outputs.OutputRow) => Promise<void>): Promise<void> {
    await org.run(async (t) => {
      // 재조정과 같은 줄을 잠근다. 프로젝트가 지워졌으면 작업도 없다.
      if (!(await lockProject(t, job.project))) return
      const now = await jobs.get(t, job.id)
      // 끊긴 것으로 보고 되돌린 뒤 다시 꺼낸 작업이면 그쪽이 기록한다.
      if (now?.status !== 'running' || now.attempts !== job.attempts) return
      const current = await outputs.get(t, job.project, job.outputId)
      if (current?.fingerprint === job.fingerprint) await apply(t, current)
      else await jobs.finishIf(t, job.id, 'running', 'superseded')
    })
  }

  async #context(org: Org, project: string, out: ExpandedOutput): Promise<GenerateContext> {
    const loaded = await org.run((t) => loadProjectTemplates(t, org.blobs, project))
    // 읽지 못한 템플릿은 「알 수 없는 템플릿」 대신 실제 원인으로 실패시킨다.
    const cause = out.templateId !== null ? loaded.errors[out.templateId] : undefined
    if (cause !== undefined) throw new Error(`템플릿을 읽을 수 없습니다: ${out.templateId}: ${cause}`)
    // 미리보기 렌더와 같은 문맥(원본·자산·폰트)이다.
    return generateContext(org, project, loaded.templates)
  }
}
