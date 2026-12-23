import { readFileSync } from 'node:fs'
import { extname } from 'node:path'
import type { Command } from 'commander'
import { sha256Hex } from '@mintage/core/hash'
import type { SourceInfo } from '@mintage/core/light'
import { CliError } from '../errors.ts'
import { resolveInside } from '../fsafe.ts'
import type { Io } from '../io.ts'
import { connectProject } from '../project.ts'

/** 공통 판(언어 없이 선언한 원본)의 locale. 서버의 SourceInfo 와 같다. */
const COMMON = '*'

// 서버는 바이트로 판정하므로 이것은 안내용이다.
const CONTENT_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
}

function readOrNull(abs: string): Buffer | null {
  try {
    return readFileSync(abs)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw e
  }
}

export type PushResult = { uploaded: { slot: string; locale: string }[] }

export type PushOptions = { server?: string; json?: boolean }

/**
 * 바뀐 원본만 올린다. 설정과 템플릿은 서버가 정본이라 올리지 않는다(config set·template put).
 * json 이면 사람용 줄을 찍지 않고, 결과 JSON 출력은 부르는 쪽이 한다. sync 도 이것을 부른다.
 */
export async function push(io: Io, opts: PushOptions): Promise<PushResult> {
  const { root, repo, client, base } = await connectProject(io, opts.server)
  // 원본을 올릴 프로젝트가 없으면 만든다. 이미 있으면 아무것도 바뀌지 않는다(설정 판도 그대로).
  await client.putJson(base, {})

  // 파일을 하나라도 못 찾으면 아무것도 올리지 않도록 먼저 모두 읽는다.
  const pending: { slot: string; locale: string; path: string; bytes: Buffer }[] = []
  for (const [slot, decl] of Object.entries(repo.sources)) {
    const entries = typeof decl === 'string' ? [[COMMON, decl] as const] : Object.entries(decl)
    for (const [locale, path] of entries) {
      const bytes = readOrNull(resolveInside(root, path))
      if (!bytes) throw new CliError(2, `source file missing: ${slot}[${locale}] ${path}`)
      pending.push({ slot, locale, path, bytes })
    }
  }

  const remote = new Map((await client.getJson<SourceInfo[]>(`${base}/sources`)).map((s) => [`${s.slot}\u0000${s.locale}`, s.hash]))
  const uploaded: PushResult['uploaded'] = []
  for (const s of pending) {
    if (remote.get(`${s.slot}\u0000${s.locale}`) === sha256Hex(s.bytes)) continue
    const query = s.locale === COMMON ? '' : `?locale=${encodeURIComponent(s.locale)}`
    const type = CONTENT_TYPES[extname(s.path).toLowerCase()] ?? 'application/octet-stream'
    await client.putBytes(`${base}/sources/${encodeURIComponent(s.slot)}${query}`, s.bytes, type)
    uploaded.push({ slot: s.slot, locale: s.locale })
    if (!opts.json) io.stdout(`uploaded source ${s.slot}[${s.locale}]\n`)
  }
  return { uploaded }
}

export function registerPush(program: Command, io: Io): void {
  program
    .command('push')
    .description('Upload the changed sources listed in mintage.json')
    .option('--server <url>', 'server URL (overrides mintage.json and MINTAGE_SERVER)')
    .option('--json', 'print machine-readable JSON')
    .action(async (opts: PushOptions) => {
      const out = await push(io, opts)
      if (opts.json) io.stdout(`${JSON.stringify(out, null, 2)}\n`)
    })
}
