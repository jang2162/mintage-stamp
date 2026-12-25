import type { Command } from 'commander'
import { ORG_BASE, builtinPresets, formatPresetTable, type Preset, type PresetInfo } from '@mintage/core/light'
import { ApiClient } from '../client.ts'
import { readToken } from '../credentials.ts'
import { CliError } from '../errors.ts'
import type { Io } from '../io.ts'
import { optionalServer } from '../project.ts'

const TARGETS = ['favicon', 'logo', 'github', 'web', 'appstore', 'custom'] as const
type Target = (typeof TARGETS)[number]

export function registerPresets(program: Command, io: Io): void {
  program
    .command('presets')
    .description('List presets: built-in and custom ones from the server, or built-in only without a server')
    .option('--target <target>', `only one target: ${TARGETS.join(', ')}`)
    .option('--json', 'print machine-readable JSON')
    .option('--server <url>', 'server URL (overrides mintage.json and MINTAGE_SERVER)')
    .action(async (opts: { target?: string; json?: boolean; server?: string }) => {
      if (opts.target && !TARGETS.includes(opts.target as Target)) {
        throw new CliError(2, `unknown target "${opts.target}"`, `one of: ${TARGETS.join(', ')}`)
      }
      const target = opts.target as Target | undefined
      const server = optionalServer(opts.server, io)

      let list: Preset[]
      if (server === null) {
        // stdout 은 표나 JSON 만 둔다 — 안내는 stderr.
        io.stderr('built-in presets only (no server configured)\n')
        list = builtinPresets.list()
      } else {
        const client = new ApiClient(server, readToken(server, io.env), io.fetch)
        await client.checkApi()
        if (!opts.json && !target) {
          const table = await client.getText(`${ORG_BASE}/presets?format=table`)
          io.stdout(table.endsWith('\n') ? table : `${table}\n`)
          return
        }
        // 서버 표는 target 으로 거르지 않으므로 목록을 받아 여기서 거른다.
        list = await client.getList<PresetInfo>(`${ORG_BASE}/presets`)
      }
      if (opts.json) {
        io.stdout(`${JSON.stringify(target ? list.filter((p) => p.target === target) : list, null, 2)}\n`)
        return
      }
      io.stdout(`${formatPresetTable(list, target ? { target } : {})}\n`)
    })
}
