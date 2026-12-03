import { resolve } from 'node:path'
import type { Command } from 'commander'
import {
  CUSTOM_PRESET_PREFIX,
  SLOT_PATTERN,
  type CustomPresetResponse,
  type PresetInfo,
  type PresetSaveResponse,
} from '@mintage/core/light'
import { ApiClient } from '../client.ts'
import { readToken } from '../credentials.ts'
import { CliError, issueLines, NAME_RULE } from '../errors.ts'
import type { Io } from '../io.ts'
import { isRecord, readJsonFile, writeJsonFile } from '../json-file.ts'
import { serverAnywhere } from '../project.ts'

/** custom/ 을 붙여 써도 받는다. 남는 이름은 SLOT_PATTERN 이어야 한다. */
function customName(arg: string): string {
  const name = arg.startsWith(CUSTOM_PRESET_PREFIX) ? arg.slice(CUSTOM_PRESET_PREFIX.length) : arg
  if (!SLOT_PATTERN.test(name)) throw new CliError(2, `invalid custom preset name "${arg}"`, NAME_RULE)
  return name
}

async function connect(io: Io, flag: string | undefined): Promise<ApiClient> {
  const server = serverAnywhere(flag, io)
  const client = new ApiClient(server, readToken(server, io.env), io.fetch)
  await client.checkApi()
  return client
}

const customPath = (name: string) => `/api/v1/presets/custom/${encodeURIComponent(name)}`

/** 412 본문의 최상위 version(R48). 0 이나 없으면 null. */
function currentVersion(body: unknown): number | null {
  return isRecord(body) && Number.isInteger(body.version) && (body.version as number) > 0 ? (body.version as number) : null
}

export function registerPreset(program: Command, io: Io): void {
  const preset = program.command('preset').description('Read or manage custom presets (custom/<name>) on the server')

  preset
    .command('get <id>')
    .description('Print a preset as { "version"?: N, "preset": {…} }, the file "preset put" takes')
    .option('--out <file>', 'write it to this file instead of stdout')
    .option('--server <url>', 'server URL (overrides mintage.json and MINTAGE_SERVER)')
    .action(async (id: string, opts: { out?: string; server?: string }) => {
      const client = await connect(io, opts.server)
      let file: { version?: number; preset: unknown }
      if (id.startsWith(CUSTOM_PRESET_PREFIX)) {
        const res = await client.getJsonOrNull<CustomPresetResponse>(customPath(customName(id)))
        if (!res) throw new CliError(2, `no preset ${id}`, 'see mintage presets')
        file = { version: res.version, preset: res.preset }
      } else {
        const res = await client.getJsonOrNull<PresetInfo>(`/api/v1/presets/${encodeURIComponent(id)}`)
        if (!res) throw new CliError(2, `no preset ${id}`, 'see mintage presets')
        // 묶음 프리셋은 사용자 프리셋으로 만들 수 없다(템플릿 종류만 올라간다). 복제 모양을 내지 않는다.
        if (res.kind !== 'template') {
          throw new CliError(
            2,
            `${id} is a built-in bundle preset; built-in bundle presets cannot be cloned`,
            'only template presets can be cloned',
          )
        }
        // 내장 프리셋은 판이 없다. 서버가 정하는 칸을 빼면 그대로 사용자 프리셋으로 올릴 수 있는 모양이다.
        const { id: _id, kind: _kind, version: _version, target: _target, builtin: _builtin, usedBy: _usedBy, ...def } = res
        file = { preset: def }
      }
      if (opts.out) {
        writeJsonFile(resolve(io.cwd, opts.out), file)
        io.stdout(`wrote ${opts.out}${file.version === undefined ? '' : ` (version ${file.version})`}\n`)
      } else {
        io.stdout(`${JSON.stringify(file, null, 2)}\n`)
      }
    })

  preset
    .command('put <name> <file>')
    .description('Create or update custom/<name> from { "version"?: N, "preset": {…} }; without a version it must be new')
    .option('--server <url>', 'server URL (overrides mintage.json and MINTAGE_SERVER)')
    .action(async (arg: string, file: string, opts: { server?: string }) => {
      const name = customName(arg)
      const doc = readJsonFile(resolve(io.cwd, file), file)
      if (!isRecord(doc) || !isRecord(doc.preset)) throw new CliError(2, `${file} must be { "version"?: N, "preset": {…} }`)
      if (doc.version !== undefined && !(Number.isInteger(doc.version) && (doc.version as number) >= 1)) {
        throw new CliError(2, `${file} has an invalid "version": ${JSON.stringify(doc.version)}`)
      }
      const version = doc.version as number | undefined
      const id = `${CUSTOM_PRESET_PREFIX}${name}`
      const client = await connect(io, opts.server)

      const path = customPath(name)
      const headers: Record<string, string> = version === undefined ? { 'If-None-Match': '*' } : { 'If-Match': `"v${version}"` }
      const res = await client.call('PUT', path, { json: doc.preset, headers })
      if (res.status === 412) {
        const now = currentVersion(res.body)
        const hint = `run mintage preset get ${id} --out <file>, edit, then put again`
        if (version === undefined) throw new CliError(2, `${id} already exists (v${now ?? '?'}); nothing was saved`, hint)
        const where = now === null ? 'does not exist on the server' : `is at v${now} on the server`
        throw new CliError(2, `version conflict: ${file} is v${version} but ${id} ${where}; nothing was saved`, hint)
      }
      if (res.status === 405) {
        throw new CliError(2, `${id} is a built-in preset name and cannot be written`, 'pick another name')
      }
      if (res.status === 422 && isRecord(res.body) && isRecord(res.body.error) && res.body.error.code === 'preset_breaks_config') {
        // 이 프리셋을 쓰는 프로젝트 설정이 새 정의로는 검증을 지나지 못한다 — 프로젝트별로 보인다.
        const projects = (res.body.projects ?? []) as { project: string; issues: { path: string; message: string }[] }[]
        const lines = projects.map((p) => `  ${p.project}:\n${issueLines(p.issues).replace(/^/gm, '  ')}`).join('\n')
        throw new CliError(2, `rejected: the change breaks the config of ${projects.length} project(s); nothing was saved\n${lines}`)
      }
      if (res.status !== 200 && res.status !== 201) throw client.failure('PUT', path, res)
      const saved = res.body as PresetSaveResponse
      io.stdout(`saved ${id} v${saved.version}\n`)
      for (const p of saved.projects) io.stdout(`  ${p.project}: queued ${p.queued}\n`)
    })

  preset
    .command('rm <name>')
    .description('Delete custom/<name>; refused while a project config uses it')
    .option('--server <url>', 'server URL (overrides mintage.json and MINTAGE_SERVER)')
    .action(async (arg: string, opts: { server?: string }) => {
      const name = customName(arg)
      const id = `${CUSTOM_PRESET_PREFIX}${name}`
      const client = await connect(io, opts.server)
      const path = customPath(name)
      // 한 사람이 쓰는 도구라 방금 받은 판으로 지운다. 그사이 바뀌었으면 412 로 알리기만 한다.
      const current = await client.getJsonOrNull<CustomPresetResponse>(path)
      if (!current) throw new CliError(2, `no preset ${id}`, 'see mintage presets')
      const res = await client.call('DELETE', path, { headers: { 'If-Match': `"v${current.version}"` } })
      if (res.status === 409) {
        const usedBy = (isRecord(res.body) && Array.isArray(res.body.usedBy) ? res.body.usedBy : []) as {
          project: string
          profile: string
        }[]
        const lines = usedBy.map((u) => `  ${u.project}: profile ${u.profile}`).join('\n')
        throw new CliError(2, `${id} is in use; nothing was removed\n${lines}`, 'change those profiles with mintage config set first')
      }
      if (res.status === 412) throw new CliError(2, `${id} changed while removing it; nothing was removed`, 'run the command again')
      if (res.status !== 204) throw client.failure('DELETE', path, res)
      io.stdout(`removed ${id}\n`)
    })
}
