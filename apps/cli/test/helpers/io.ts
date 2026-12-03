import type { Io } from '../../src/io.ts'

export type TestIo = Io & { out: string[]; err: string[] }

/** 출력을 모으는 Io. stdin 은 주어진 문자열을 돌려준다. */
export function testIo(cwd: string, env: Record<string, string | undefined> = {}, stdin = ''): TestIo {
  const out: string[] = []
  const err: string[] = []
  return {
    cwd,
    env,
    out,
    err,
    stdout: (s) => void out.push(s),
    stderr: (s) => void err.push(s),
    readStdin: async () => stdin,
    readLine: async (prompt) => {
      err.push(prompt)
      return stdin.split(/\r?\n/)[0] ?? ''
    },
  }
}
