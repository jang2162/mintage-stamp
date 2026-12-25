import { existsSync } from 'node:fs'
import { basename, join } from 'node:path'
import type { Command } from 'commander'
import { ORG_BASE, PROJECT_PATTERN, suggestOutputs, type ConfigResponse, type OutputInfo } from '@mintage/core/light'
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
      const base = `${ORG_BASE}/projects/${project}`
      // 있으면 그대로 쓰고(설정 판도 그대로 — read 토큰으로도 연결된다), 없을 때만 기본 설정 판 1 로 만든다.
      let existing = await client.getJsonOrNull<ConfigResponse>(`${base}/config`)
      if (!existing) {
        await client.putJson(base, {})
        existing = await client.getJson<ConfigResponse>(`${base}/config`)
      }
      const { config } = existing
      const listed = await client.getList<OutputInfo>(`${base}/outputs`)
      const outputs = suggestOutputs(listed)
      // 전개된 산출물이 없어 제안하지 못한 프로필은 따로 알린다.
      const pending = Object.keys(config.profiles)
        .sort()
        .filter((profile) => !(profile in outputs))

      writeJsonFile(path, { server, project, sources: {}, outputs })
      io.stdout(`created ${MANIFEST_FILE} for project ${project} on ${server}\n`)
      if (pending.length > 0) io.stdout(`no outputs yet: ${pending.join(', ')}\n`)
    })
}
