import { readFileSync } from 'node:fs'
import { extname } from 'node:path'
import type { Command } from 'commander'
import { sha256Hex, type ManifestPushResponse, type SourceInfo } from '@mintage/core/light'
import { ApiClient } from '../client.ts'
import { readToken } from '../credentials.ts'
import { CliError } from '../errors.ts'
import { resolveInside } from '../fsafe.ts'
import type { Io } from '../io.ts'
import { diffManifest, type ManifestDiff } from '../manifest-diff.ts'
import { loadProject, resolveServer } from '../project.ts'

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

export type PushResult = {
  uploaded: { slot: string; locale: string }[]
  templates: string[]
  diff: ManifestDiff
  result: ManifestPushResponse
}

function diffLines(diff: ManifestDiff): string[] {
  return [
    ...diff.added.map((n) => `+ profile ${n}`),
    ...diff.removed.map((n) => `- profile ${n}`),
    ...diff.changed.map((n) => `~ profile ${n}`),
    ...diff.other.map((k) => `~ ${k}`),
  ]
}

export type PushOptions = { server?: string; json?: boolean }

/** push 를 실행한다. json 이면 사람용 줄을 찍지 않고, 결과 JSON 출력은 부르는 쪽이 한다. sync 도 이것을 부른다. */
export async function push(io: Io, opts: PushOptions): Promise<PushResult> {
  const { root, manifest, raw } = loadProject(io.cwd)
  const server = resolveServer({ flag: opts.server, manifest, env: io.env })
  const client = new ApiClient(server, readToken(server, io.env), io.fetch)
  await client.checkApi()
  const base = `/api/v1/projects/${manifest.project}`
  await client.putJson(base, {})

  // 파일을 하나라도 못 찾으면 아무것도 올리지 않도록 먼저 모두 읽는다.
  const pending: { slot: string; locale: string; path: string; bytes: Buffer }[] = []
  for (const [slot, decl] of Object.entries(manifest.sources)) {
    const entries = typeof decl === 'string' ? [[COMMON, decl] as const] : Object.entries(decl)
    for (const [locale, path] of entries) {
      const bytes = readOrNull(resolveInside(root, path))
      if (!bytes) throw new CliError(2, `source file missing: ${slot}[${locale}] ${path}`)
      pending.push({ slot, locale, path, bytes })
    }
  }
  const templateDocs: { name: string; doc: unknown }[] = []
  for (const [name, path] of Object.entries(manifest.templates ?? {})) {
    const bytes = readOrNull(resolveInside(root, path))
    if (!bytes) throw new CliError(2, `template file missing: ${name} ${path}`)
    try {
      templateDocs.push({ name, doc: JSON.parse(bytes.toString('utf8')) })
    } catch (e) {
      throw new CliError(2, `template ${name} (${path}) is not valid JSON: ${(e as Error).message}`)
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

  const templates: string[] = []
  for (const t of templateDocs) {
    await client.putJson(`${base}/templates/${encodeURIComponent(t.name)}`, t.doc)
    templates.push(t.name)
    if (!opts.json) io.stdout(`uploaded template ${t.name}\n`)
  }

  const before = await client.getJsonOrNull<unknown>(`${base}/manifest`)
  const diff = diffManifest(before, manifest)
  if (!opts.json) {
    const lines = diffLines(diff)
    io.stdout(lines.length ? `${lines.join('\n')}\n` : 'manifest unchanged\n')
  }
  // 사람이 쓴 그대로 올린다 — 서버가 다시 파싱하고, GET manifest 도 이 형태를 돌려준다.
  const result = await client.putJson<ManifestPushResponse>(`${base}/manifest`, raw)

  if (!opts.json) {
    io.stdout(
      `outputs ${result.outputs}, queued ${result.queued}, unchanged ${result.unchanged}, failed ${result.failed}, removed ${result.removed}\n`,
    )
  }
  return { uploaded, templates, diff, result }
}

export function registerPush(program: Command, io: Io): void {
  program
    .command('push')
    .description('Upload sources, templates and mintage.json to the server')
    .option('--server <url>', 'server URL (overrides mintage.json and MINTAGE_SERVER)')
    .option('--json', 'print machine-readable JSON')
    .action(async (opts: PushOptions) => {
      const out = await push(io, opts)
      if (opts.json) io.stdout(`${JSON.stringify(out, null, 2)}\n`)
    })
}
