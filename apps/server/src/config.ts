import { authConfig } from '@sillplate/auth/config'
import type { AuthValues } from '@sillplate/auth/config'
import { checkConfig, ConfigError, coreBase, encryptionConfig, env, mergeFragments, publicConfig } from '@sillplate/config'
import type { CheckResult, ConfigFragment, CoreBaseValues, EncryptionValues } from '@sillplate/config'
import { dbConfig } from '@sillplate/db'
import type { DbValues } from '@sillplate/db'
import { telemetryConfig } from '@sillplate/telemetry/config'
import { z } from 'zod'

export { ConfigError }

export type Config = {
  dataDir: string
  publicUrl: string
  host: string
  port: number
  workers: number
  maxUploadBytes: number
  /** 빌드한 웹 앱 디렉터리. 없으면 API 만 낸다. */
  webDir?: string
  /** `/api/config` 로 화면에 내는 값. 스키마에서 공개로 표시한 것만 든다. */
  publicValues: Record<string, unknown>
  log: { level: string; format: 'json' | 'pretty' }
  /** `createAuth` 가 그대로 받는 것. */
  auth: Pick<CoreBaseValues, 'PUBLIC_URL' | 'DEPLOYMENT_MODE' | 'TRUST_PROXY'> & AuthValues
  /** `SECRET_ENCRYPTION_KEYS`. 인증 앱의 비밀값을 암호화해 저장한다. */
  encryptionKeys: string
}

type Env = Record<string, string | undefined>

/** 이름이 바뀐 변수(옛 이름 → 새 이름). 옛 이름은 받지 않고, 적혀 있으면 알리고 멈춘다. */
const RENAMED: Record<string, string> = { MINTAGE_PUBLIC_URL: 'PUBLIC_URL' }

/** 새 이름 없이 없어진 변수. 값이 남아 있어도 뜨고 알리기만 한다. 0.2.x 로 되돌릴 때는 `.env` 에 있어야 한다. */
export const RETIRED: Record<string, string> = {
  MINTAGE_ADMIN_TOKEN: '웹에는 계정으로 로그인합니다. 이전 버전으로 되돌릴 일이 없으면 삭제하세요.',
  MINTAGE_TRUST_PROXY: 'TRUST_PROXY에 프록시의 주소나 대역을 입력하세요.',
}

const serviceConfig = z.object({
  MINTAGE_DATA_DIR: env(z.string().default('/data'), { description: '원본과 산출물 파일을 둘 디렉터리.' }),
  MINTAGE_WORKERS: env(z.coerce.number().int().min(1).max(8).default(2), { description: '동시에 만드는 산출물 수(1~8).' }),
  MINTAGE_WEB_DIR: env(z.string().optional(), {
    description: '빌드한 웹 관리 화면의 디렉터리. 비우면 API만 제공한다. 이미지에는 정해져 있다.',
    example: './apps/web/dist',
  }),
})

const appFragments: ConfigFragment[] = [coreBase, authConfig, encryptionConfig, telemetryConfig]
const allFragments: ConfigFragment[] = [...appFragments, dbConfig]
export const schema: ConfigFragment = mergeFragments(allFragments, serviceConfig)

/** 설정을 검증한다. 틀린 값을 모두 모아 돌려준다. `database` 가 거짓이면 DB 의 변수는 보지 않는다(`sqlite check` 처럼 DB 가 필요 없는 명령). */
export function check(source: Env, opts: { database: boolean } = { database: false }): CheckResult {
  const result = checkConfig({
    core: opts.database ? allFragments : appFragments,
    service: serviceConfig,
    env: source,
    // 조직 기능 없이 클라우드로 띄우면 모든 고객의 데이터가 기본 조직 하나에 모인다.
    selfhostOnly: true,
    retired: RETIRED,
  })
  // `checkConfig` 의 `renamed` 를 쓰지 않는다. 새 이름에 같은 값이 있으면 경고만 하고 뜬다.
  const extra = Object.entries(RENAMED)
    // compose 는 비운 값을 빈 글자로 넘긴다.
    .filter(([old]) => source[old])
    .map(([old, now]) => ({ key: old, message: `${old}의 이름이 ${now}로 변경됐습니다. 이름을 바꾸고 다시 시작하세요.` }))
  if (extra.length === 0) return result
  return { ok: false, issues: [...extra, ...(result.ok ? [] : result.issues)], warnings: result.warnings }
}

type Values = z.output<typeof serviceConfig> & CoreBaseValues & AuthValues & EncryptionValues

export function loadConfig(source: Env, onWarning: (message: string) => void = () => undefined): Config {
  const result = check(source)
  for (const warning of result.warnings) onWarning(warning)
  if (!result.ok) throw new ConfigError(result.issues)
  // core 조각은 값의 타입이 지워져 있어 여기서 한 번 단언한다.
  const v = result.values as unknown as Values
  return {
    dataDir: v.MINTAGE_DATA_DIR,
    publicUrl: v.PUBLIC_URL,
    host: v.HOST,
    port: v.PORT,
    workers: v.MINTAGE_WORKERS,
    maxUploadBytes: 20 * 1024 * 1024,
    publicValues: publicConfig(result.values, schema),
    log: { level: v.LOG_LEVEL, format: v.LOG_FORMAT },
    auth: { PUBLIC_URL: v.PUBLIC_URL, DEPLOYMENT_MODE: v.DEPLOYMENT_MODE, TRUST_PROXY: v.TRUST_PROXY, AUTH_SECRET: v.AUTH_SECRET },
    encryptionKeys: v.SECRET_ENCRYPTION_KEYS,
    ...(v.MINTAGE_WEB_DIR ? { webDir: v.MINTAGE_WEB_DIR } : {}),
  }
}

export type DatabaseConfig = DbValues & { dataDir: string }

/** DB 를 다루는 명령(`serve`, `migrate` 등)의 설정. 나머지 설정도 함께 검증해 틀린 것을 한 번에 알린다. */
export function loadDatabaseConfig(source: Env, onWarning: (message: string) => void = () => undefined): DatabaseConfig {
  const result = check(source, { database: true })
  for (const warning of result.warnings) onWarning(warning)
  if (!result.ok) throw new ConfigError(result.issues)
  const v = result.values as unknown as Values & DbValues
  return {
    DATABASE_URL: v.DATABASE_URL,
    DATABASE_POOL_MAX: v.DATABASE_POOL_MAX,
    MIGRATE_ON_START: v.MIGRATE_ON_START,
    dataDir: v.MINTAGE_DATA_DIR,
  }
}
