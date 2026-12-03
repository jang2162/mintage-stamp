/** 사람이 읽을 실패. code 1 은 실행 실패(네트워크·서버·산출물), 2 는 사용법·설정·검증 오류. */
export class CliError extends Error {
  readonly code: 1 | 2
  readonly hint?: string

  constructor(code: 1 | 2, message: string, hint?: string) {
    super(message)
    this.name = 'CliError'
    this.code = code
    if (hint !== undefined) this.hint = hint
  }
}

/** 검증 이슈를 `  <path>: <message>` 줄로 바꾼다. 빈 경로는 문서 전체를 뜻한다. */
export function issueLines(issues: readonly { path: string; message: string }[]): string {
  return issues.map((i) => `  ${i.path || '(root)'}: ${i.message}`).join('\n')
}
