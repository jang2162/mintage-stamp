import type { createLogger } from '@sillplate/telemetry'

type Logger = ReturnType<typeof createLogger>

let logger: Logger | undefined

/** 서버를 띄울 때 한 번 부른다. 부르지 않으면(명령, 시험) 콘솔에 사람이 읽는 줄로 남긴다. */
export function useLogger(next: Logger): void {
  logger = next
}

const plain = (value: unknown): unknown => (value instanceof Error ? { message: value.message, stack: value.stack } : value)

/** pino 는 `err` 자리의 Error 만 풀어 쓰고 다른 자리의 것은 빈 객체로 남긴다. */
function fields(detail: unknown): object {
  if (detail === undefined) return {}
  if (detail instanceof Error || typeof detail !== 'object' || detail === null) return { err: detail }
  return Object.fromEntries(Object.entries(detail).map(([k, v]) => [k, plain(v)]))
}

const rest = (detail: unknown): unknown[] => (detail === undefined ? [] : [detail])

/** 비밀값(토큰, 쿠키, 설정 본문)은 넘기지 않는다. */
export const log = {
  info: (message: string): void => (logger ? logger.info(message) : console.log(message)),
  warn: (message: string): void => (logger ? logger.warn(message) : console.warn(message)),
  error: (message: string, detail?: unknown): void =>
    logger ? logger.error(fields(detail), message) : console.error(message, ...rest(detail)),
}
