import { createAuth } from '@sillplate/auth'
import type { Auth } from '@sillplate/auth'
import type { Config } from './config.ts'
import { log } from './log.ts'
import type { Pg } from './pg/client.ts'
import * as previousAdminToken from './repo/previous-admin-token.ts'

/** 사람의 로그인, 첫 설정, 계정 복구. 서버와 명령(`setup`, `admin`)이 같은 것을 쓴다. 토큰은 `auth.ts` 가 본다. */
export function createLogin(config: Pick<Config, 'auth' | 'encryptionKeys'>, pg: Pg): Auth {
  return createAuth({
    pool: pg.pool,
    config: config.auth,
    // 이름을 바꾸면 쿠키의 이름이 바뀌어 모두 다시 로그인한다.
    service: { name: 'mintage-stamp', command: 'docker compose exec mintage mintage-server' },
    setup: {
      // 쓴 것으로 적지 않는다. 적으면 아직 이 토큰을 쓰는 CLI 가 있는 것처럼 보인다.
      verifyPreviousToken: async (token) => (await previousAdminToken.check(pg.db, token)) === 'ok',
    },
    secondFactor: { encryptionKeys: config.encryptionKeys },
    onEvent: ({ action, outcome, user, address }) =>
      log.info(`[auth] ${action} ${outcome} (계정 ${user?.username ?? '알 수 없음'}, 주소 ${address ?? '없음'})`),
    onWarning: (message) => log.warn(`경고: ${message}`),
  })
}
