import type { ProjectDetail, ProjectSummary } from '@mintage/core'
import { sql } from 'kysely'
import type { OrgTx } from '../tenant.ts'

/** 없으면 만든다. 만들었으면 true. */
export async function ensure(t: OrgTx, slug: string): Promise<boolean> {
  const r = await t.trx
    .insertInto('projects')
    .values({ org_id: t.orgId, slug, created_at: new Date() })
    .onConflict((c) => c.doNothing())
    .executeTakeFirst()
  return r.numInsertedOrUpdatedRows === 1n
}

export async function exists({ trx }: OrgTx, slug: string): Promise<boolean> {
  return (await trx.selectFrom('projects').select('slug').where('slug', '=', slug).executeTakeFirst()) !== undefined
}

export async function list({ trx }: OrgTx): Promise<string[]> {
  return (await trx.selectFrom('projects').select('slug').orderBy('slug').execute()).map((r) => r.slug)
}

/**
 * 그 프로젝트가 쓰는 blob 이면 그 내용 형식을, 아니면 undefined 를 돌려준다.
 * 원본의 모든 판, 산출물 파일(마지막으로 만든 files), 프로젝트 템플릿의 모든 판, 프로젝트 자산을 본다. 템플릿은 JSON 이다.
 */
export async function blobContentType({ trx }: OrgTx, project: string, hash: string): Promise<string | undefined> {
  const { rows } = await sql<{ type: string }>`
    SELECT type FROM (
      SELECT 1 AS place, content_type AS type FROM sources WHERE project = ${project} AND hash = ${hash}
      UNION ALL
      SELECT 2, f ->> 'contentType' FROM outputs o, jsonb_array_elements(o.files_json::jsonb) f
        WHERE o.project = ${project} AND f ->> 'hash' = ${hash}
      UNION ALL
      SELECT 3, 'application/json' FROM template_versions WHERE project = ${project} AND hash = ${hash}
      UNION ALL
      SELECT 4, content_type FROM assets WHERE project = ${project} AND hash = ${hash}
    ) found ORDER BY place LIMIT 1`.execute(trx)
  return rows[0]?.type
}

type SummaryRow = {
  slug: string
  config_version: number | null
  done: number
  pending: number
  failed: number
  source_slots: number
  updated_at: Date
}

const summary = (r: SummaryRow): ProjectSummary => ({
  name: r.slug,
  // 프로젝트를 만들 때 판 1 을 함께 만드므로 판이 없는 프로젝트는 없다.
  configVersion: r.config_version ?? 0,
  outputs: { done: r.done, pending: r.pending, failed: r.failed },
  sourceSlots: r.source_slots,
  updatedAt: r.updated_at.toISOString(),
})

async function summaryRows({ trx }: OrgTx, slug?: string): Promise<SummaryRow[]> {
  // 개수는 bigint 라 글자로 온다. int 로 바꿔 받는다. GREATEST 는 NULL 을 건너뛴다.
  const { rows } = await sql<SummaryRow>`
    SELECT p.slug, c.version AS config_version, o.done, o.pending, o.failed, s.slots AS source_slots,
      GREATEST(p.created_at, c.latest, s.latest, o.latest) AS updated_at
    FROM projects p
    CROSS JOIN LATERAL (SELECT MAX(version) AS version, MAX(created_at) AS latest FROM project_configs WHERE project = p.slug) c
    CROSS JOIN LATERAL (SELECT COUNT(DISTINCT slot)::int AS slots, MAX(created_at) AS latest FROM sources WHERE project = p.slug) s
    CROSS JOIN LATERAL (
      SELECT (COUNT(*) FILTER (WHERE status = 'done'))::int AS done, (COUNT(*) FILTER (WHERE status = 'pending'))::int AS pending,
        (COUNT(*) FILTER (WHERE status = 'failed'))::int AS failed, MAX(updated_at) AS latest
      FROM outputs WHERE project = p.slug
    ) o
    ${slug === undefined ? sql`` : sql`WHERE p.slug = ${slug}`}
    ORDER BY p.slug`.execute(trx)
  return rows
}

/** 조직의 모든 프로젝트의 요약, 이름순. */
export async function summaries(t: OrgTx): Promise<ProjectSummary[]> {
  return (await summaryRows(t)).map(summary)
}

/** 요약과 최근 작업 10개(최신 먼저). 작업의 updatedAt 은 끝난·시작한·넣은 시각 중 가장 나중 단계의 것이다. */
export async function detail(t: OrgTx, slug: string): Promise<ProjectDetail | undefined> {
  const [row] = await summaryRows(t, slug)
  if (!row) return undefined
  const jobs = await t.trx
    .selectFrom('jobs')
    .select(['output_id', 'status', 'error', 'created_at', 'started_at', 'finished_at'])
    .where('project', '=', slug)
    .orderBy('id', 'desc')
    .limit(10)
    .execute()
  return {
    ...summary(row),
    recentJobs: jobs.map((j) => ({
      outputId: j.output_id,
      status: j.status,
      error: j.error,
      updatedAt: (j.finished_at ?? j.started_at ?? j.created_at).toISOString(),
    })),
  }
}

/**
 * 프로젝트와 그 기록(설정 판·원본·산출물·작업·템플릿 판·자산·묶인 토큰)을 지운다. blob 은 다른 프로젝트와 공유될 수 있어 남긴다.
 * `lockProject` 를 부른 트랜잭션 안에서 부른다.
 */
export async function remove({ trx }: OrgTx, slug: string): Promise<void> {
  for (const table of ['project_configs', 'sources', 'outputs', 'jobs', 'template_versions', 'assets', 'tokens'] as const) {
    await trx.deleteFrom(table).where('project', '=', slug).execute()
  }
  await trx.deleteFrom('projects').where('slug', '=', slug).execute()
}
