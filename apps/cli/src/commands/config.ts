import type { Command } from 'commander'
import type { ConfigResponse, ConfigSaveResponse } from '@mintage/core/light'
import { diffConfig, diffLines } from '../config-diff.ts'
import { CliError } from '../errors.ts'
import type { Io } from '../io.ts'
import { isRecord, readJsonFile, writeJsonFile } from '../json-file.ts'
import { connectProject, repoFile } from '../project.ts'

const SET_HINT = 'run mintage config get --out <file>, edit, then set again'

const conflict = (file: string, version: number, now: string) =>
  new CliError(2, `version conflict: ${file} is v${version} but the server is at ${now}; nothing was saved`, SET_HINT)

export function registerConfig(program: Command, io: Io): void {
  const config = program.command('config').description("Read or save the project's config on the server")

  config
    .command('get')
    .description('Print the current config with its version, or save it to a file')
    .option('--out <file>', 'write { "version": N, "config": {…} } to this file inside the repository')
    .option('--json', 'print machine-readable JSON')
    .option('--server <url>', 'server URL (overrides mintage.json and MINTAGE_SERVER)')
    .action(async (opts: { out?: string; json?: boolean; server?: string }) => {
      const { root, client, base } = await connectProject(io, opts.server)
      const res = await client.getJson<ConfigResponse>(`${base}/config`)
      const file = { version: res.version, config: res.config }
      if (!opts.out) {
        io.stdout(`${JSON.stringify(file, null, 2)}\n`)
        return
      }
      writeJsonFile(repoFile(root, io.cwd, opts.out), file)
      io.stdout(opts.json ? `${JSON.stringify({ out: opts.out, version: res.version })}\n` : `wrote ${opts.out} (version ${res.version})\n`)
    })

  config
    .command('set <file>')
    .description('Save a file written by "config get --out"; fails if the server moved past its version')
    .option('--server <url>', 'server URL (overrides mintage.json and MINTAGE_SERVER)')
    .action(async (file: string, opts: { server?: string }) => {
      const { root, client, base } = await connectProject(io, opts.server)
      const doc = readJsonFile(repoFile(root, io.cwd, file), file)
      // 판 없이 저장하면 그사이 남이 저장한 것을 덮는다. 판은 get 이 남긴 값만 쓰고 서버에서 새로 받지 않는다.
      if (!isRecord(doc) || !Number.isInteger(doc.version)) {
        throw new CliError(2, 'config file has no version; run mintage config get --out <file>')
      }
      if (!isRecord(doc.config)) throw new CliError(2, `${file} has no "config" object`, SET_HINT)
      const version = doc.version as number

      const current = await client.getJson<ConfigResponse>(`${base}/config`)
      // 판이 다르면 diff 는 남의 변경을 되돌리는 것을 내 변경처럼 보여 준다. 찍지 않고 같은 충돌로 끝낸다(PUT 의 If-Match 는 경합 창을 막는다).
      if (current.version !== version) throw conflict(file, version, `v${current.version}`)
      const lines = diffLines(diffConfig(current.config, doc.config))
      io.stdout(lines.length ? `${lines.join('\n')}\n` : 'config unchanged\n')

      const path = `${base}/config`
      const res = await client.call('PUT', path, { json: doc.config, headers: { 'If-Match': `"v${version}"` } })
      if (res.status === 412) {
        const now = isRecord(res.body) && Number.isInteger(res.body.version) ? `v${res.body.version as number}` : 'a newer version'
        throw conflict(file, version, now)
      }
      if (res.status !== 200) throw client.failure('PUT', path, res)
      const saved = res.body as ConfigSaveResponse
      io.stdout(`saved version ${saved.version}\n`)
      io.stdout(
        `outputs ${saved.outputs}, queued ${saved.queued}, unchanged ${saved.unchanged}, failed ${saved.failed}, removed ${saved.removed}\n`,
      )
    })
}
