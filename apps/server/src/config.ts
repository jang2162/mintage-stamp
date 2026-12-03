export type Config = {
  dataDir: string
  adminToken: string
  publicUrl: string
  port: number
  workers: number
  maxUploadBytes: number
  /** 리버스 프록시 뒤라 X-Forwarded-For 의 맨 오른쪽 값을 클라이언트 IP 로 믿는다. */
  trustProxy: boolean
  /** 빌드한 웹 앱 디렉터리. 없으면 API 만 낸다. */
  webDir?: string
}

export class ConfigError extends Error {
  constructor(variable: string, reason: string) {
    super(`${variable}: ${reason}`)
    this.name = 'ConfigError'
  }
}

function intIn(env: Record<string, string | undefined>, name: string, def: number, min: number, max: number): number {
  const raw = env[name]
  if (raw === undefined || raw === '') return def
  if (!/^\d+$/.test(raw)) throw new ConfigError(name, `정수여야 한다(받은 값: ${raw})`)
  const n = Number(raw)
  if (n < min || n > max) throw new ConfigError(name, `${min}–${max} 범위여야 한다(받은 값: ${raw})`)
  return n
}

export function loadConfig(env: Record<string, string | undefined>): Config {
  const adminToken = env.MINTAGE_ADMIN_TOKEN
  if (!adminToken) throw new ConfigError('MINTAGE_ADMIN_TOKEN', '필수다')
  if (adminToken.length < 32) throw new ConfigError('MINTAGE_ADMIN_TOKEN', '32자 이상이어야 한다')

  const rawUrl = env.MINTAGE_PUBLIC_URL
  if (!rawUrl) throw new ConfigError('MINTAGE_PUBLIC_URL', '필수다')
  if (!/^https?:\/\/\S+$/.test(rawUrl)) {
    throw new ConfigError('MINTAGE_PUBLIC_URL', 'http:// 또는 https:// 로 시작해야 한다')
  }

  const trust = env.MINTAGE_TRUST_PROXY
  if (trust !== undefined && trust !== '' && trust !== '0' && trust !== '1') {
    throw new ConfigError('MINTAGE_TRUST_PROXY', `0 또는 1 이어야 한다(받은 값: ${trust})`)
  }

  return {
    dataDir: env.MINTAGE_DATA_DIR || '/data',
    adminToken,
    publicUrl: rawUrl.replace(/\/+$/, ''),
    port: intIn(env, 'PORT', 8080, 1, 65535),
    workers: intIn(env, 'MINTAGE_WORKERS', 2, 1, 8),
    maxUploadBytes: 20 * 1024 * 1024,
    trustProxy: trust === '1',
    ...(env.MINTAGE_WEB_DIR ? { webDir: env.MINTAGE_WEB_DIR } : {}),
  }
}
