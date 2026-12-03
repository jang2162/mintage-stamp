import { readFileSync } from 'node:fs'
import { CliError } from './errors.ts'
import { writeFileAtomic } from './fsafe.ts'

/** 명령 인자로 받은 JSON 파일을 읽는다. 없거나 JSON 이 아니면 사용법 오류(종료 코드 2)다. shown 은 메시지에 쓸 경로다. */
export function readJsonFile(abs: string, shown: string): unknown {
  let text: string
  try {
    text = readFileSync(abs, 'utf8')
  } catch (e) {
    throw new CliError(2, `cannot read ${shown}: ${(e as NodeJS.ErrnoException).code ?? (e as Error).message}`)
  }
  try {
    return JSON.parse(text) as unknown
  } catch (e) {
    throw new CliError(2, `${shown} is not valid JSON: ${(e as Error).message}`)
  }
}

/** 2칸 들여쓰기와 끝 줄바꿈으로 원자적으로 쓴다 — 사람이 고쳐 다시 올리는 파일이다. */
export function writeJsonFile(abs: string, value: unknown): void {
  writeFileAtomic(abs, new TextEncoder().encode(`${JSON.stringify(value, null, 2)}\n`))
}

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}
