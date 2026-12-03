import type { Command } from 'commander'
import { SLOT_PATTERN } from '@mintage/core/light'
import { CliError, NAME_RULE } from '../errors.ts'
import type { Io } from '../io.ts'
import { readJsonFile } from '../json-file.ts'
import { connectProject, repoFile } from '../project.ts'

export function registerTemplate(program: Command, io: Io): void {
  const template = program.command('template').description('Manage project templates on the server')

  template
    .command('put <name> <file>')
    .description('Upload a template JSON file as project/<name>')
    .option('--server <url>', 'server URL (overrides mintage.json and MINTAGE_SERVER)')
    .action(async (name: string, file: string, opts: { server?: string }) => {
      if (!SLOT_PATTERN.test(name)) {
        throw new CliError(2, `invalid template name "${name}"`, NAME_RULE)
      }
      const { root, client, base } = await connectProject(io, opts.server)
      const doc = readJsonFile(repoFile(root, io.cwd, file), file)
      // 검증은 서버가 한다(422 는 이슈 줄과 종료 코드 2).
      await client.putJson(`${base}/templates/${encodeURIComponent(name)}`, doc)
      io.stdout(`uploaded template ${name} (use it as project/${name})\n`)
    })
}
