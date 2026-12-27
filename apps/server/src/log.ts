import type { createLogger } from '@sillplate/telemetry'
import { safeError } from '@sillplate/telemetry/error'

type Logger = ReturnType<typeof createLogger>

let logger: Logger | undefined

/** 서버를 띄울 때 한 번 부른다. 부르지 않으면(명령, 시험) 콘솔에 사람이 읽는 줄로 남긴다. */
export function useLogger(next: Logger | undefined): void {
  logger = next
}

/**
 * 오류 하나는 `err` 에, 이름을 붙여 넘긴 것은 그 이름에 싣는다. 오류에서 행의 값(`detail`, 값이 섞인 문구)은 뺀다.
 * 로거는 `err`, `error`, `cause` 자리만 가려 주고 콘솔은 속성을 모두 찍으므로 넘기기 전에 여기서 한다.
 */
function fields(detail: unknown): object {
  const named = detail instanceof Error || typeof detail !== 'object' || detail === null ? { err: detail } : detail
  return Object.fromEntries(Object.entries(named).map(([k, v]) => [k, v instanceof Error ? safeError(v) : v]))
}

/** 비밀값(토큰, 쿠키, 설정 본문)은 넘기지 않는다. */
export const log = {
  info: (message: string): void => (logger ? logger.info(message) : console.log(message)),
  warn: (message: string): void => (logger ? logger.warn(message) : console.warn(message)),
  error: (message: string, detail?: unknown): void => {
    const rest = detail === undefined ? [] : [fields(detail)]
    if (logger) logger.error(rest[0] ?? {}, message)
    else console.error(message, ...rest)
  },
}
