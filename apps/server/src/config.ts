import { checkConfig, ConfigError, coreBase, env, mergeFragments, publicConfig } from '@sillplate/config'
import type { CheckResult, ConfigFragment, ConfigIssue } from '@sillplate/config'
import { dbConfig } from '@sillplate/db'
import { telemetryConfig } from '@sillplate/telemetry/config'
import { z } from 'zod'

export { ConfigError }

export type Config = {
  dataDir: string
  adminToken: string
  publicUrl: string
  host: string
  port: number
  workers: number
  maxUploadBytes: number
  /** 리버스 프록시 뒤라 X-Forwarded-For 의 맨 오른쪽 값을 클라이언트 IP 로 믿는다. */
  trustProxy: boolean
  /** 빌드한 웹 앱 디렉터리. 없으면 API 만 낸다. */
  webDir?: string
  /** `/api/config` 로 화면에 내는 값. 스키마에서 공개로 표시한 것만 든다. */
  publicValues: Record<string, unknown>
  log: { level: string; format: 'json' | 'pretty' }
}

type Env = Record<string, string | undefined>

/** 이름이 바뀐 변수(옛 이름 → 새 이름). 옛 이름은 받지 않고, 적혀 있으면 알리고 멈춘다. */
const RENAMED: Record<string, string> = { MINTAGE_PUBLIC_URL: 'PUBLIC_URL' }

/**
 * core 의 `TRUST_PROXY`(프록시 주소의 목록)는 뺀다. Hono 에는 이 목록을 읽을 곳이 없어 적어도 아무 일이 없는 변수가 된다.
 * 켜고 끄는 `MINTAGE_TRUST_PROXY` 를 그대로 쓴다.
 */
const base = (coreBase as z.ZodObject<Record<string, z.ZodType>>).omit({ TRUST_PROXY: true })

const serviceConfig = z.object({
  MINTAGE_ADMIN_TOKEN: env(z.string().min(32), {
    description: '관리 토큰(32자 이상). 웹 관리 화면에 로그인하고 토큰을 발급할 때 쓴다. 만들기: `openssl rand -base64 48`',
    secret: true,
    example: '<32자 이상의 비밀 값>',
  }),
  MINTAGE_DATA_DIR: env(z.string().default('/data'), { description: '원본과 산출물 파일을 둘 디렉터리.' }),
  MINTAGE_WORKERS: env(z.coerce.number().int().min(1).max(8).default(2), { description: '동시에 만드는 산출물 수(1~8).' }),
  MINTAGE_TRUST_PROXY: env(z.enum(['0', '1', 'false', 'true']).default('0'), {
    description: '`1`이면 로그인 실패를 셀 때 `X-Forwarded-For`의 마지막 주소를 쓴다. 리버스 프록시 뒤에서만 켠다.',
  }),
  MINTAGE_WEB_DIR: env(z.string().optional(), {
    description: '빌드한 웹 관리 화면의 디렉터리. 비우면 API만 제공한다. 이미지에는 정해져 있다.',
    example: './apps/web/dist',
  }),
})

const appFragments: ConfigFragment[] = [base, telemetryConfig]
const allFragments: ConfigFragment[] = [...appFragments, dbConfig]
export const schema: ConfigFragment = mergeFragments(allFragments, serviceConfig)

/** 설정을 검증한다. 틀린 값을 모두 모아 돌려준다. `database` 가 거짓이면 DB 의 변수는 보지 않는다(`sqlite check` 처럼 DB 가 필요 없는 명령). */
export function check(source: Env, opts: { database: boolean } = { database: false }): CheckResult {
  const result = checkConfig({ core: opts.database ? allFragments : appFragments, service: serviceConfig, env: source })
  const extra: ConfigIssue[] = Object.entries(RENAMED)
    // compose 는 비운 값을 빈 글자로 넘긴다.
    .filter(([old]) => source[old])
    .map(([old, now]) => ({ key: old, message: `${old}의 이름이 ${now}로 변경됐습니다. 이름을 바꾸고 다시 시작하세요.` }))
  // 조직 기능 없이 클라우드로 띄우면 모든 고객의 데이터가 기본 조직 하나에 모인다.
  if (source.DEPLOYMENT_MODE === 'cloud') {
    extra.push({ key: 'DEPLOYMENT_MODE', message: '이 버전은 cloud를 지원하지 않습니다. selfhost로 설정하세요.' })
  }
  if (extra.length === 0) return result
  return { ok: false, issues: [...extra, ...(result.ok ? [] : result.issues)], warnings: result.warnings }
}

type Values = z.output<typeof serviceConfig> & {
  PUBLIC_URL: string
  HOST: string
  PORT: number
  LOG_LEVEL: string
  LOG_FORMAT: 'json' | 'pretty'
}

export function loadConfig(source: Env, onWarning: (message: string) => void = () => undefined): Config {
  const result = check(source)
  for (const warning of result.warnings) onWarning(warning)
  if (!result.ok) throw new ConfigError(result.issues)
  // core 조각은 값의 타입이 지워져 있어 여기서 한 번 단언한다.
  const v = result.values as unknown as Values
  return {
    dataDir: v.MINTAGE_DATA_DIR,
    adminToken: v.MINTAGE_ADMIN_TOKEN,
    publicUrl: v.PUBLIC_URL,
    host: v.HOST,
    port: v.PORT,
    workers: v.MINTAGE_WORKERS,
    maxUploadBytes: 20 * 1024 * 1024,
    trustProxy: v.MINTAGE_TRUST_PROXY === '1' || v.MINTAGE_TRUST_PROXY === 'true',
    publicValues: publicConfig(result.values, schema),
    log: { level: v.LOG_LEVEL, format: v.LOG_FORMAT },
    ...(v.MINTAGE_WEB_DIR ? { webDir: v.MINTAGE_WEB_DIR } : {}),
  }
}

export type DatabaseConfig = { DATABASE_URL: string; DATABASE_POOL_MAX: number; MIGRATE_ON_START: boolean; dataDir: string }

/** DB 를 다루는 명령(`serve`, `migrate` 등)의 설정. 나머지 설정도 함께 검증해 틀린 것을 한 번에 알린다. */
export function loadDatabaseConfig(source: Env, onWarning: (message: string) => void = () => undefined): DatabaseConfig {
  const result = check(source, { database: true })
  for (const warning of result.warnings) onWarning(warning)
  if (!result.ok) throw new ConfigError(result.issues)
  const v = result.values as unknown as Values & Omit<DatabaseConfig, 'dataDir'>
  return {
    DATABASE_URL: v.DATABASE_URL,
    DATABASE_POOL_MAX: v.DATABASE_POOL_MAX,
    MIGRATE_ON_START: v.MIGRATE_ON_START,
    dataDir: v.MINTAGE_DATA_DIR,
  }
}
