import type { Command } from 'commander'
import { SLOT_PATTERN, type ListResponse, type TemplateSaveResponse, type TemplateVersionInfo } from '@mintage/core/light'
import { CliError, NAME_RULE } from '../errors.ts'
import type { Io } from '../io.ts'
import { readJsonFile } from '../json-file.ts'
import { connectProject, repoFile } from '../project.ts'

/** 412 본문의 최상위 version. 0 이나 없으면 null. */
function currentVersion(body: unknown): number | null {
  const v = (body as { version?: unknown } | null)?.version
  return Number.isInteger(v) && (v as number) > 0 ? (v as number) : null
}

export function registerTemplate(program: Command, io: Io): void {
  const template = program.command('template').description('Manage project templates on the server')

  template
    .command('put <name> <file>')
    .description('Upload a template JSON file as project/<name>, overwriting the current version unless --if-version is given')
    .option('--if-version <n>', 'save only if the server is at this version')
    .option('--server <url>', 'server URL (overrides mintage.json and MINTAGE_SERVER)')
    .action(async (name: string, file: string, opts: { ifVersion?: string; server?: string }) => {
      if (!SLOT_PATTERN.test(name)) {
        throw new CliError(2, `invalid template name "${name}"`, NAME_RULE)
      }
      if (opts.ifVersion !== undefined && !/^[1-9][0-9]{0,8}$/.test(opts.ifVersion)) {
        throw new CliError(2, `--if-version must be a version number: ${opts.ifVersion}`)
      }
      const { root, client, base } = await connectProject(io, opts.server)
      const doc = readJsonFile(repoFile(root, io.cwd, file), file)
      const path = `${base}/templates/${encodeURIComponent(name)}`

      // 레포의 파일이 정본이다: 판을 적지 않으면 지금 서버의 판을 읽어 그 판으로 덮는다(없으면 새로 만든다).
      let expected: number | null
      if (opts.ifVersion !== undefined) expected = Number(opts.ifVersion)
      else expected = (await client.getJson<ListResponse<TemplateVersionInfo>>(`${path}/versions?limit=1`)).data[0]?.version ?? null
      const headers: Record<string, string> = expected === null ? { 'If-None-Match': '*' } : { 'If-Match': `"v${expected}"` }

      // 검증은 서버가 한다(422 는 이슈 줄과 종료 코드 2).
      const res = await client.call('PUT', path, { json: doc, headers })
      if (res.status === 412) {
        const now = currentVersion(res.body)
        const where = now === null ? 'does not exist on the server' : `is at v${now} on the server`
        const hint = opts.ifVersion !== undefined ? 'drop --if-version to overwrite the current version' : 'run the command again'
        throw new CliError(2, `version conflict: project/${name} ${where}; nothing was saved`, hint)
      }
      if (res.status !== 200 && res.status !== 201) throw client.failure('PUT', path, res)
      io.stdout(`saved template ${name} v${(res.body as TemplateSaveResponse).version}\n`)
    })
}
