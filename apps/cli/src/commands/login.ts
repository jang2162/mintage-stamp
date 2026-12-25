import { ORG_BASE } from '@mintage/core/light'
import type { Command } from 'commander'
import { saveToken } from '../credentials.ts'
import { ApiClient } from '../client.ts'
import { CliError } from '../errors.ts'
import type { Io } from '../io.ts'
import { loadProject, resolveServer } from '../project.ts'

export function registerLogin(program: Command, io: Io): void {
  program
    .command('login')
    .description('Save an API token for a server')
    .option('--server <url>', 'server URL')
    .option('--token-stdin', 'read the token from stdin instead of prompting')
    .action(async (opts: { server?: string; tokenStdin?: boolean }) => {
      let repo
      try {
        repo = loadProject(io.cwd).repo
      } catch {
        // mintage.json 이 없거나 깨졌어도 login 은 --server 로 할 수 있다.
      }
      const server = resolveServer({ flag: opts.server, repo, env: io.env })
      const entered = opts.tokenStdin ? (await io.readStdin()).split(/\r?\n/)[0] : await io.readLine(`Token for ${server}: `)
      const token = entered?.trim() ?? ''
      if (!token) throw new CliError(2, 'no token given', 'pipe it in with --token-stdin')

      const client = new ApiClient(server, token, io.fetch)
      await client.checkApi()
      await client.getJson(`${ORG_BASE}/presets`) // 401 이면 여기서 CliError(2), 저장하지 않는다.
      saveToken(server, token, io.env)
      io.stdout(`logged in to ${server}\n`)
    })
}
