import { sql } from 'kysely'
import type { OrgTx } from '../../tenant.ts'

/**
 * SQLite 에서는 트랜잭션이 동기라 두 저장이 겹칠 수 없었다. PostgreSQL 에서는 여기의 잠금이 그 일을 한다.
 *
 * 교착을 막으려면 언제나 `lockOrg` → `lockProject`(여럿이면 이름순)의 순서로 잡는다. 확인할 값은 잠근 뒤에 읽는다.
 * 모두 트랜잭션이 끝나면 풀린다.
 */

/** 다른 advisory lock 과 겹치지 않게 하는 고정값. */
const ORG_LOCK_SEED = 57020261225

/**
 * 조직이 나눠 쓰는 것(프리셋, 글꼴)을 지킨다. 그것을 고치면 `exclusive`, 그것을 읽어 프로젝트를 고치면 `shared` 다.
 * 새로 만드는 프리셋은 잠글 줄이 없어 줄 잠금으로는 막을 수 없다.
 */
export async function lockOrg({ trx, orgId }: OrgTx, kind: 'shared' | 'exclusive'): Promise<void> {
  const lock = sql.raw(kind === 'shared' ? 'pg_advisory_xact_lock_shared' : 'pg_advisory_xact_lock')
  await sql`SELECT ${lock}(hashtextextended(${orgId}, ${sql.lit(ORG_LOCK_SEED)}))`.execute(trx)
}

/** 프로젝트의 줄을 잠근다. 프로젝트가 없으면 false. 확인한 뒤에 지워진 프로젝트에 쓰지 않으려면 쓰기 전에 부른다. */
export async function lockProject({ trx }: OrgTx, slug: string): Promise<boolean> {
  return (await trx.selectFrom('projects').select('slug').where('slug', '=', slug).forUpdate().executeTakeFirst()) !== undefined
}
