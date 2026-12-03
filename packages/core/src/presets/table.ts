import type { Preset } from './types.ts'

const HEADERS = ['id', 'title', 'sizes', 'formats', 'constraints']

function sizes(p: Preset): string {
  const list = p.devices ? Object.values(p.devices) : p.outputs
  if (list.length === 0) return '-'
  return [...new Set(list.map((o) => `${o.width}×${o.height}`))].join(', ')
}

function formats(p: Preset): string {
  if (p.outputs.length === 0) return '-'
  return [...new Set(p.outputs.map((o) => (o.alpha ? o.format : `${o.format} (no alpha)`)))].join(', ')
}

function constraints(p: Preset): string {
  const c = p.constraints
  if (!c) return '-'
  return [c.minCount !== undefined && `min ${c.minCount}`, c.maxCount !== undefined && `max ${c.maxCount}`].filter(Boolean).join(', ')
}

// 한글 같은 전각 글자는 두 칸을 차지한다.
function width(s: string): number {
  let w = 0
  for (const ch of s) w += /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿＀-｠]/u.test(ch) ? 2 : 1
  return w
}

const pad = (s: string, n: number) => s + ' '.repeat(Math.max(0, n - width(s)))

export function formatPresetTable(presets: Preset[], opts: { target?: Preset['target'] } = {}): string {
  const picked = opts.target ? presets.filter((p) => p.target === opts.target) : presets
  const targets = [...new Set(picked.map((p) => p.target))]
  const rows = picked.map((p) => ({ target: p.target, cells: [p.id, p.title, sizes(p), formats(p), constraints(p)] }))
  const widths = HEADERS.map((h, i) => Math.max(width(h), ...rows.map((r) => width(r.cells[i]))))
  const line = (cells: string[]) =>
    cells
      .map((c, i) => pad(c, widths[i]))
      .join('  ')
      .trimEnd()

  const blocks = targets.map((t) => {
    const body = rows.filter((r) => r.target === t).map((r) => line(r.cells))
    return [`[${t}]`, line(HEADERS), line(widths.map((w) => '-'.repeat(w))), ...body].join('\n')
  })
  return blocks.join('\n\n')
}
