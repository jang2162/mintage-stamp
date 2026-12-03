import { existsSync, renameSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import type { Command } from 'commander'
import { PROJECT_PATTERN } from '@mintage/core/light'
import { ApiClient } from '../client.ts'
import { readToken } from '../credentials.ts'
import { CliError } from '../errors.ts'
import type { Io } from '../io.ts'
import { loadProject, MANIFEST_FILE, resolveServer } from '../project.ts'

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
    .description('Create mintage.json and register the project on the server')
    .option('--server <url>', 'server URL')
    .option('--project <slug>', 'project slug (default: from the directory name)')
    .action(async (opts: { server?: string; project?: string }) => {
      const manifestPath = join(io.cwd, MANIFEST_FILE)
      let server: string
      let project: string
      if (existsSync(manifestPath)) {
        // 이미 있는 매니페스트는 덮지 않는다 — 서버에 프로젝트만 만든다.
        const { manifest } = loadProject(io.cwd)
        server = resolveServer({ flag: opts.server, manifest, env: io.env })
        project = manifest.project
      } else {
        server = resolveServer({ flag: opts.server, env: io.env })
        const slug = opts.project ?? slugFrom(basename(io.cwd))
        if (!slug || !PROJECT_PATTERN.test(slug)) {
          throw new CliError(
            2,
            `cannot make a project slug from "${opts.project ?? basename(io.cwd)}"`,
            'pass --project <slug> (lowercase letters, digits, hyphens)',
          )
        }
        project = slug
      }

      const client = new ApiClient(server, readToken(server, io.env), io.fetch)
      await client.checkApi()
      await client.putJson(`/api/v1/projects/${project}`, {})

      if (!existsSync(manifestPath)) {
        const skeleton = { server, project, locales: ['en'], defaultLocale: 'en', sources: {}, profiles: {} }
        const tmp = `${manifestPath}.${process.pid}.tmp`
        writeFileSync(tmp, `${JSON.stringify(skeleton, null, 2)}\n`)
        renameSync(tmp, manifestPath)
        io.stdout(`created ${MANIFEST_FILE} and registered project ${project} on ${server}\n`)
      } else {
        io.stdout(`${MANIFEST_FILE} kept; registered project ${project} on ${server}\n`)
      }
    })
}
