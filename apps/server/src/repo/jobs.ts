import type { Db } from '../db.ts'

export type JobStatus = 'queued' | 'running' | 'done' | 'failed' | 'superseded'

export type JobRow = {
  id: number
  project: string
  outputId: string
  fingerprint: string
  status: JobStatus
  error: string | null
  attempts: number
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
}

type Raw = {
  id: number
  project: string
  output_id: string
  fingerprint: string
  status: JobStatus
  error: string | null
  attempts: number
  created_at: string
  started_at: string | null
  finished_at: string | null
}

const map = (r: Raw): JobRow => ({
  id: r.id,
  project: r.project,
  outputId: r.output_id,
  fingerprint: r.fingerprint,
  status: r.status,
  error: r.error,
  attempts: r.attempts,
  createdAt: r.created_at,
  startedAt: r.started_at,
  finishedAt: r.finished_at,
})

export function enqueue(db: Db, project: string, outputId: string, fingerprint: string): JobRow {
  const r = db
    .prepare(
      `INSERT INTO jobs (project, output_id, fingerprint, status, created_at)
       VALUES (?, ?, ?, 'queued', ?) RETURNING *`,
    )
    .get(project, outputId, fingerprint, new Date().toISOString())
  return map(r as Raw)
}

export function get(db: Db, id: number): JobRow | undefined {
  const r = db.prepare('SELECT * FROM jobs WHERE id = ?').get(id)
  return r ? map(r as Raw) : undefined
}

/** 가장 오래된 queued 작업을 running 으로 바꿔 돌려준다. 없으면 undefined. */
export function claimNext(db: Db): JobRow | undefined {
  const r = db
    .prepare(
      `UPDATE jobs SET status = 'running', attempts = attempts + 1, started_at = ?
       WHERE id = (SELECT id FROM jobs WHERE status = 'queued' ORDER BY id LIMIT 1) RETURNING *`,
    )
    .get(new Date().toISOString())
  return r ? map(r as Raw) : undefined
}

export function finish(db: Db, id: number, status: 'done' | 'failed' | 'superseded', error: string | null = null): void {
  db.prepare('UPDATE jobs SET status = ?, error = ?, finished_at = ? WHERE id = ?').run(status, error, new Date().toISOString(), id)
}

/** 작업이 아직 expected 상태일 때만 끝낸다. 바꿨으면 true. */
export function finishIf(
  db: Db,
  id: number,
  expected: JobStatus,
  status: 'done' | 'failed' | 'superseded',
  error: string | null = null,
): boolean {
  return (
    Number(
      db
        .prepare('UPDATE jobs SET status = ?, error = ?, finished_at = ? WHERE id = ? AND status = ?')
        .run(status, error, new Date().toISOString(), id, expected).changes,
    ) > 0
  )
}

/** 같은 출력의 대기 중 작업을 superseded 로 닫는다. */
export function supersedeQueued(db: Db, project: string, outputId: string): void {
  db.prepare(
    `UPDATE jobs SET status = 'superseded', finished_at = ?
     WHERE project = ? AND output_id = ? AND status = 'queued'`,
  ).run(new Date().toISOString(), project, outputId)
}

/** 서버 재시작 때: running 을 queued 로 되돌린다. 되돌린 개수를 돌려준다. */
export function requeueRunning(db: Db): number {
  return Number(db.prepare(`UPDATE jobs SET status = 'queued', started_at = NULL WHERE status = 'running'`).run().changes)
}

/** 같은 출력·지문의 queued 또는 running 작업이 있는가. */
export function hasActive(db: Db, project: string, outputId: string, fingerprint: string): boolean {
  return (
    db
      .prepare(`SELECT 1 FROM jobs WHERE project = ? AND output_id = ? AND fingerprint = ? AND status IN ('queued', 'running') LIMIT 1`)
      .get(project, outputId, fingerprint) !== undefined
  )
}
