import type { ConfigVersionInfo } from '@mintage/core'
import type { Page } from '../http/shape.ts'
import type { OrgTx } from '../tenant.ts'

export type StoredConfig = { version: number; json: string }

/** 최신 판. 판이 하나도 없으면 null. */
export async function current({ trx }: OrgTx, project: string): Promise<StoredConfig | null> {
  const query = trx.selectFrom('project_configs').select(['version', 'json']).where('project', '=', project)
  return (await query.orderBy('version', 'desc').limit(1).executeTakeFirst()) ?? null
}

/** 프로젝트마다의 최신 판, 이름순. */
export function currentAll({ trx }: OrgTx): Promise<(StoredConfig & { project: string })[]> {
  return trx
    .selectFrom('project_configs')
    .distinctOn('project')
    .select(['project', 'version', 'json'])
    .orderBy('project')
    .orderBy('version', 'desc')
    .execute()
}

export async function get({ trx }: OrgTx, project: string, version: number): Promise<StoredConfig | null> {
  const query = trx.selectFrom('project_configs').select(['version', 'json']).where('project', '=', project)
  return (await query.where('version', '=', version).executeTakeFirst()) ?? null
}

/** 다음 판으로 저장하고 그 판 번호를 돌려준다. 프로젝트를 잠그고 판을 확인한 트랜잭션 안에서 부른다. */
export async function insert(t: OrgTx, project: string, json: string, tokenId: string | null): Promise<number> {
  const version = ((await current(t, project))?.version ?? 0) + 1
  await t.trx
    .insertInto('project_configs')
    .values({ org_id: t.orgId, project, version, json, created_at: new Date(), token_id: tokenId })
    .execute()
  return version
}

/** 최신 판 먼저. 폐기된 토큰도 이름은 남는다. */
export async function list({ trx }: OrgTx, project: string, page?: Page): Promise<ConfigVersionInfo[]> {
  const rows = await trx
    .selectFrom('project_configs as c')
    .leftJoin('tokens as t', 't.id', 'c.token_id')
    .select(['c.version', 'c.created_at', 't.name as token_name'])
    .where('c.project', '=', project)
    .orderBy('c.version', 'desc')
    .$if(page?.cursor !== undefined, (q) => q.where('c.version', '<', Number(page!.cursor)))
    .$if(page !== undefined, (q) => q.limit(page!.limit + 1))
    .execute()
  return rows.map((r) => ({ version: r.version, createdAt: r.created_at.toISOString(), tokenName: r.token_name }))
}
