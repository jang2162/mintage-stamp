import type { Command } from 'commander'
import { builtinPresets, formatPresetTable } from '@mintage/core/light'
import { CliError } from '../errors.ts'
import type { Io } from '../io.ts'

const TARGETS = ['favicon', 'logo', 'github', 'web', 'appstore', 'custom'] as const
type Target = (typeof TARGETS)[number]

export function registerPresets(program: Command, io: Io): void {
  program
    .command('presets')
    .description('List the built-in presets (works offline)')
    .option('--target <target>', `only one target: ${TARGETS.join(', ')}`)
    .option('--json', 'print machine-readable JSON')
    .action((opts: { target?: string; json?: boolean }) => {
      if (opts.target && !TARGETS.includes(opts.target as Target)) {
        throw new CliError(2, `unknown target "${opts.target}"`, `one of: ${TARGETS.join(', ')}`)
      }
      const target = opts.target as Target | undefined
      const list = builtinPresets.list()
      if (opts.json) {
        io.stdout(`${JSON.stringify(target ? list.filter((p) => p.target === target) : list, null, 2)}\n`)
        return
      }
      io.stdout(`${formatPresetTable(list, target ? { target } : {})}\n`)
    })
}
