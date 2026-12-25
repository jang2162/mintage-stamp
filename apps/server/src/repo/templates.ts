import type { TemplateVersionInfo } from '@mintage/core'
import type { Page } from '../http/shape.ts'
import type { OrgTx } from '../tenant.ts'

/** 템플릿의 한 판. updatedAt 은 그 판을 만든 시각이다. */
export type TemplateRow = { project: string; name: string; version: number; hash: string; updatedAt: string }

type Raw = { project: string; name: string; version: number; hash: string; created_at: Date }
const COLUMNS = ['project', 'name', 'version', 'hash', 'created_at'] as const
const map = (r: Raw): TemplateRow => ({
  project: r.project,
  name: r.name,
  version: r.version,
  hash: r.hash,
  updatedAt: r.created_at.toISOString(),
})

/** 다음 판으로 저장하고 그 판 번호를 돌려준다. 프로젝트를 잠그고 판을 확인한 트랜잭션 안에서 부른다. */
export async function put(t: OrgTx, project: string, name: string, hash: string, tokenId: string | null = null): Promise<number> {
  const version = ((await get(t, project, name))?.version ?? 0) + 1
  await t.trx
    .insertInto('template_versions')
    .values({ org_id: t.orgId, project, name, version, hash, created_at: new Date(), token_id: tokenId })
    .execute()
  return version
}

/** 현재(최신) 판. */
export async function get({ trx }: OrgTx, project: string, name: string): Promise<TemplateRow | undefined> {
  const query = trx.selectFrom('template_versions').select(COLUMNS).where('project', '=', project).where('name', '=', name)
  const r = await query.orderBy('version', 'desc').limit(1).executeTakeFirst()
  return r && map(r)
}

export async function getVersion({ trx }: OrgTx, project: string, name: string, version: number): Promise<TemplateRow | undefined> {
  const query = trx.selectFrom('template_versions').select(COLUMNS).where('project', '=', project).where('name', '=', name)
  const r = await query.where('version', '=', version).executeTakeFirst()
  return r && map(r)
}

/** 템플릿마다 현재 판, 이름순. */
export async function list({ trx }: OrgTx, project: string): Promise<TemplateRow[]> {
  const rows = await trx
    .selectFrom('template_versions')
    .distinctOn('name')
    .select(COLUMNS)
    .where('project', '=', project)
    .orderBy('name')
    .orderBy('version', 'desc')
    .execute()
  return rows.map(map)
}

/** 최신 판 먼저. 폐기된 토큰도 이름은 남는다. */
export async function versions({ trx }: OrgTx, project: string, name: string, page?: Page): Promise<TemplateVersionInfo[]> {
  const rows = await trx
    .selectFrom('template_versions as v')
    .leftJoin('tokens as t', 't.id', 'v.token_id')
    .select(['v.version', 'v.created_at', 't.name as token_name'])
    .where('v.project', '=', project)
    .where('v.name', '=', name)
    .orderBy('v.version', 'desc')
    .$if(page?.cursor !== undefined, (q) => q.where('v.version', '<', Number(page!.cursor)))
    .$if(page !== undefined, (q) => q.limit(page!.limit + 1))
    .execute()
  return rows.map((r) => ({ version: r.version, createdAt: r.created_at.toISOString(), tokenName: r.token_name }))
}

/** 그 이름의 판을 모두 지운다. */
export async function remove({ trx }: OrgTx, project: string, name: string): Promise<void> {
  await trx.deleteFrom('template_versions').where('project', '=', project).where('name', '=', name).execute()
}
