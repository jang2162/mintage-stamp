import { Command, CommanderError } from 'commander'
import pkg from '../package.json' with { type: 'json' }
import { CliError } from './errors.ts'
import { registerCapture } from './commands/capture.ts'
import { registerConfig } from './commands/config.ts'
import { registerInit } from './commands/init.ts'
import { registerLogin } from './commands/login.ts'
import { registerPreset } from './commands/preset.ts'
import { registerPresets } from './commands/presets.ts'
import { registerPull } from './commands/pull.ts'
import { registerPush } from './commands/push.ts'
import { registerStatus } from './commands/status.ts'
import { registerSync } from './commands/sync.ts'
import { registerTemplate } from './commands/template.ts'
import type { Io } from './io.ts'

function program(io: Io): Command {
  const root = new Command('mintage')
    .description('Client for a mintage-stamp server')
    .version(pkg.version)
    .exitOverride()
    .configureOutput({ writeOut: (s) => io.stdout(s), writeErr: (s) => io.stderr(s) })
  registerLogin(root, io)
  registerInit(root, io)
  registerPresets(root, io)
  registerPreset(root, io)
  registerConfig(root, io)
  registerTemplate(root, io)
  registerPush(root, io)
  registerPull(root, io)
  registerStatus(root, io)
  registerCapture(root, io)
  registerSync(root, io)
  return root
}

/** 명령 하나를 실행하고 종료 코드를 돌려준다. process.exit 는 부르지 않는다. */
export async function runCli(argv: string[], io: Io): Promise<number> {
  try {
    await program(io).parseAsync(argv, { from: 'user' })
    return 0
  } catch (e) {
    if (e instanceof CommanderError) {
      // 도움말·버전은 0. 사용법 오류는 commander 가 이미 stderr 에 적었다.
      return e.exitCode === 0 ? 0 : 2
    }
    if (e instanceof CliError) {
      io.stderr(`error: ${e.message}\n`)
      if (e.hint) io.stderr(`hint: ${e.hint}\n`)
      return e.code
    }
    const err = e instanceof Error ? e : new Error(String(e))
    io.stderr(`error: unexpected: ${err.message}\n`)
    if (io.env.MINTAGE_DEBUG === '1' && err.stack) io.stderr(`${err.stack}\n`)
    return 1
  }
}
