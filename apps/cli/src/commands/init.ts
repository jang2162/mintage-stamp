import { existsSync } from 'node:fs'
import { basename, join } from 'node:path'
import type { Command } from 'commander'
import { PROJECT_PATTERN, suggestOutputPath, type ConfigResponse, type OutputInfo } from '@mintage/core/light'
import { ApiClient } from '../client.ts'
import { readToken } from '../credentials.ts'
import { CliError } from '../errors.ts'
import type { Io } from '../io.ts'
import { writeJsonFile } from '../json-file.ts'
import { MANIFEST_FILE, resolveServer } from '../project.ts'

/** 디렉터리 이름을 PROJECT_PATTERN 에 맞는 slug 로 바꾼다. 못 만들면 null. */
function slugFrom(name: string): string | null {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 63)
    .replace(/-+$/, '')
  return PROJECT_PATTERN.test(slug) ? slug : null
}

/**
 * 서버 산출물로 프로필마다 받을 경로를 제안한다. 전개에 성공한 산출물(지문이 있음)이 하나도 없는 프로필은
 * 원본이 없어 아직 만들 수 없는 것이라 제안하지 않고 pending 에 담는다. 축은 실패한 행까지 포함해 센다 —
 * 원본이 일부 언어만 있어도 받을 경로는 모든 언어를 담아야 한다.
 */
export function suggestOutputs(profiles: string[], outputs: OutputInfo[]): { outputs: Record<string, string>; pending: string[] } {
  const byProfile = new Map<string, OutputInfo[]>()
  for (const o of outputs) byProfile.set(o.key.profile, [...(byProfile.get(o.key.profile) ?? []), o])
  const result: Record<string, string> = {}
  const pending: string[] = []
  for (const profile of [...profiles].sort()) {
    const rows = byProfile.get(profile) ?? []
    if (!rows.some((o) => o.fingerprint !== '')) {
      pending.push(profile)
      continue
    }
    const many = (pick: (o: OutputInfo) => string | null) => new Set(rows.map(pick)).size > 1
    result[profile] = suggestOutputPath(profile, {
      bundle: rows.some((o) => o.bundle),
      format: rows.find((o) => o.format !== null)?.format ?? null,
      axes: { locale: many((o) => o.key.locale), device: many((o) => o.key.device), shot: many((o) => o.key.shot) },
    })
  }
  return { outputs: result, pending }
}

export function registerInit(program: Command, io: Io): void {
  program
    .command('init')
    .description('Connect this repository to a server project and write mintage.json with suggested output paths')
    .option('--server <url>', 'server URL (default: MINTAGE_SERVER, then the server of the last mintage login)')
    .option('--project <id>', 'project id (default: from the directory name); created on the server if missing')
    .action(async (opts: { server?: string; project?: string }) => {
      const path = join(io.cwd, MANIFEST_FILE)
      if (existsSync(path)) {
        throw new CliError(2, `${MANIFEST_FILE} already exists`, 'edit it by hand, or remove it to connect again')
      }
      const server = resolveServer({ flag: opts.server, env: io.env })
      const project = opts.project ?? slugFrom(basename(io.cwd))
      if (!project || !PROJECT_PATTERN.test(project)) {
        throw new CliError(
          2,
          `cannot make a project id from "${opts.project ?? basename(io.cwd)}"`,
          'pass --project <id> (lowercase letters, digits, hyphens)',
        )
      }

      const client = new ApiClient(server, readToken(server, io.env), io.fetch)
      await client.checkApi()
      const base = `/api/v1/projects/${project}`
      // 있으면 그대로 쓰고(설정 판도 그대로), 없으면 기본 설정 판 1 로 만든다.
      await client.putJson(base, {})
      const { config } = await client.getJson<ConfigResponse>(`${base}/config`)
      const listed = await client.getJson<OutputInfo[]>(`${base}/outputs`)
      const { outputs, pending } = suggestOutputs(Object.keys(config.profiles), listed)

      writeJsonFile(path, { server, project, sources: {}, outputs })
      io.stdout(`created ${MANIFEST_FILE} for project ${project} on ${server}\n`)
      if (pending.length > 0) io.stdout(`no outputs yet: ${pending.join(', ')}\n`)
    })
}
