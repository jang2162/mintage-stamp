import { createInterface } from 'node:readline'

/** 명령이 바깥과 닿는 자리. 테스트는 프로세스를 띄우지 않고 이것을 바꿔 끼운다. */
export type Io = {
  cwd: string
  env: Record<string, string | undefined>
  stdout(s: string): void
  stderr(s: string): void
  readStdin(): Promise<string>
  /** prompt 를 stderr 에 적고 한 줄을 읽어 돌려준다. EOF 를 기다리지 않는다. */
  readLine(prompt: string): Promise<string>
  /** 주면 ApiClient 가 전역 fetch 대신 쓴다. */
  fetch?: typeof fetch
}

async function readAll(): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString('utf8')
}

async function readLine(prompt: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stderr, terminal: process.stdin.isTTY })
  try {
    return await new Promise<string>((resolve) => {
      rl.once('close', () => resolve(''))
      rl.question(prompt, resolve)
    })
  } finally {
    rl.close()
  }
}

export const processIo: Io = {
  cwd: process.cwd(),
  env: process.env,
  stdout: (s) => void process.stdout.write(s),
  stderr: (s) => void process.stderr.write(s),
  readStdin: readAll,
  readLine,
}
