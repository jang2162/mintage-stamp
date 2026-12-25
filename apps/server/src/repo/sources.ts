import type { Selectable } from 'kysely'
import { sql } from 'kysely'
import type { Page } from '../http/shape.ts'
import type { OrgTx } from '../tenant.ts'
import type { OrgDatabase } from '../pg/types.ts'

export type SourceRow = {
  project: string
  slot: string
  /** 언어 코드. 공통 판은 '*' */
  locale: string
  version: number
  hash: string
  contentType: string
  /** 바이트 수. */
  size: number
  createdAt: string
}

const map = (r: Selectable<OrgDatabase['sources']>): SourceRow => ({
  project: r.project,
  slot: r.slot,
  locale: r.locale,
  version: r.version,
  hash: r.hash,
  contentType: r.content_type,
  size: r.size,
  createdAt: r.created_at.toISOString(),
})

/** 같은 (slot, locale) 의 다음 판 번호로 넣고 그 행을 돌려준다. `lockProject` 를 부른 트랜잭션 안에서 부른다. */
export async function put(t: OrgTx, s: Omit<SourceRow, 'version' | 'createdAt'>): Promise<SourceRow> {
  const last = await t.trx
    .selectFrom('sources')
    .select('version')
    .where('project', '=', s.project)
    .where('slot', '=', s.slot)
    .where('locale', '=', s.locale)
    .orderBy('version', 'desc')
    .limit(1)
    .executeTakeFirst()
  const row = await t.trx
    .insertInto('sources')
    .values({
      org_id: t.orgId,
      project: s.project,
      slot: s.slot,
      locale: s.locale,
      version: (last?.version ?? 0) + 1,
      hash: s.hash,
      content_type: s.contentType,
      size: s.size,
      created_at: new Date(),
    })
    .returningAll()
    .executeTakeFirstOrThrow()
  return map(row)
}

/** 슬롯·로케일마다 가장 큰 version 한 행. */
export async function latest({ trx }: OrgTx, project: string): Promise<SourceRow[]> {
  const rows = await trx
    .selectFrom('sources')
    .distinctOn(['slot', 'locale'])
    .selectAll()
    .where('project', '=', project)
    .orderBy('slot')
    .orderBy('locale')
    .orderBy('version', 'desc')
    .execute()
  return rows.map(map)
}

/** `<올린 시각의 밀리초>-<넣은 순번>` */
export const CURSOR = /^\d{1,15}-\d{1,15}$/

/** 그 자리의 모든 언어·판. 최신 먼저(같은 시각이면 나중에 넣은 것 먼저). */
export async function versions({ trx }: OrgTx, project: string, slot: string, page?: Page): Promise<(SourceRow & { cursor: string })[]> {
  const [ms, seq] = page?.cursor?.split('-') ?? []
  const rows = await trx
    .selectFrom('sources')
    .selectAll()
    .where('project', '=', project)
    .where('slot', '=', slot)
    .orderBy('created_at', 'desc')
    .orderBy('seq', 'desc')
    .$if(ms !== undefined, (q) => q.where(sql<boolean>`(created_at, seq) < (${new Date(Number(ms))}, ${seq})`))
    .$if(page !== undefined, (q) => q.limit(page!.limit + 1))
    .execute()
  return rows.map((r) => ({ ...map(r), cursor: `${r.created_at.getTime()}-${r.seq}` }))
}

/** 그 자리의 모든 언어·판을 지우고 지운 행 수를 돌려준다. */
export async function removeSlot({ trx }: OrgTx, project: string, slot: string): Promise<number> {
  const r = await trx.deleteFrom('sources').where('project', '=', project).where('slot', '=', slot).executeTakeFirst()
  return Number(r.numDeletedRows)
}
