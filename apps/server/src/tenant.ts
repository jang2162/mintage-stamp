import { withTenant } from '@sillplate/db'
import type { DbMode } from '@sillplate/db'
import type { Transaction } from 'kysely'
import type { Pg } from './pg/client.ts'
import type { OrgDatabase } from './pg/types.ts'

/** 조직 하나의 행만 보이는 트랜잭션. 저장 계층의 함수는 이것을 받는다. 넣는 행의 org_id 는 여기서만 온다. */
export type OrgTx = { readonly orgId: string; readonly trx: Transaction<OrgDatabase> }

/**
 * 조직 데이터에 닿는 유일한 길. `run` 하나가 트랜잭션 하나이고, 던지면 모두 되돌린다.
 *
 * - `run` 안에서 요청 본문을 읽거나, 그림을 만들거나, 다른 일을 기다리지 않는다. 연결을 쥔 채라 풀이 마른다.
 * - `run` 안에서 풀이나 다른 `run` 을 쓰지 않는다. 연결을 둘 쥐면 풀이 찼을 때 서로 기다린다.
 */
export type Tenant = {
  readonly orgId: string
  run<T>(work: (t: OrgTx) => Promise<T>): Promise<T>
}

/** orgId 는 요청이 보낸 값이 아니라 서버가 확인한 조직의 것이어야 한다. */
export function tenantOf(pg: Pg, mode: DbMode, orgId: string): Tenant {
  return {
    orgId,
    run: (work) => withTenant(pg.db, orgId, (trx) => work({ orgId, trx: trx as Transaction<OrgDatabase> }), mode),
  }
}
