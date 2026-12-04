import { readFileSync } from 'node:fs'

import example from './fixtures/project-config.example.json' with { type: 'json' }
import {
  builtinPresets,
  builtinTemplates,
  expandProject,
  FontSet,
  generateOutput,
  loadBundledFonts,
  outputKeyId,
  parseProjectConfig,
  pngChunkTypes,
  sha256Hex,
} from '../src/index.ts'
import type { GenerateContext, GeneratedFile, SourceIndex } from '../src/index.ts'

const fixture = (p: string) => new Uint8Array(readFileSync(new URL(`./fixtures/${p}`, import.meta.url)))

// 고정 원본: 해시는 내용의 sha256 이다. 화면 원본은 언어마다 따로 둔다.
const images = {
  logo: fixture('images/logo.svg'),
  screen: fixture('images/screen-portrait.png'),
  wide: fixture('images/wide.png'),
}
const blobs = new Map<string, Uint8Array>(Object.values(images).map((b) => [sha256Hex(b), b]))
const h = (b: Uint8Array) => sha256Hex(b)

const sources: SourceIndex = {
  logo: { '*': h(images.logo) },
  'screen-home': { ko: h(images.screen), en: h(images.screen) },
  'screen-list': { ko: h(images.wide), en: h(images.screen) },
}

const FORBIDDEN = ['tIME', 'tEXt', 'iTXt', 'zTXt', 'eXIf']

async function run(): Promise<{ errors: string[]; files: (GeneratedFile & { output: string })[] }> {
  const fonts = await loadBundledFonts()
  const ctx: GenerateContext = {
    loadBlob: async (hash) => {
      const blob = blobs.get(hash)
      if (!blob) throw new Error(`no blob ${hash}`)
      return blob
    },
    loadAsset: async (hash) => {
      throw new Error(`no asset ${hash}`)
    },
    fonts: new FontSet(fonts),
    templates: builtinTemplates,
  }
  // 스펙 예시에 logo 묶음을 하나 더해 로고 생성기도 끝에서 끝으로 지난다.
  const json = structuredClone(example) as typeof example & { profiles: Record<string, unknown> }
  json.profiles.logo = { preset: 'logo' }
  const config = parseProjectConfig(json, builtinPresets, { templateNames: [] })
  const outs = expandProject(config, sources, {
    presets: builtinPresets,
    templates: builtinTemplates,
    fontHashes: fonts.map((f) => f.hash),
  })
  const errors = outs.flatMap((o) => (o.error ? [o.error] : []))
  const files: (GeneratedFile & { output: string })[] = []
  for (const out of outs.filter((o) => !o.error)) {
    for (const f of await generateOutput(out, ctx)) files.push({ ...f, output: outputKeyId(out.key) })
  }
  return { errors, files }
}

// 파일 이름은 산출물 안에서만 유일하다. 산출물 ID 와 짝지어 센다.
const screenshots = ['ko', 'en'].flatMap((l) =>
  ['iphone-6.9', 'ipad-13'].flatMap((d) => ['home', 'list'].map((s) => `appstore/${s}/${d}/${l} screenshot.png`)),
)
const EXPECTED_NAMES = [
  'readme-banner/-/-/en readme-banner.png',
  ...[
    'favicon.ico',
    'favicon.svg',
    'favicon-96x96.png',
    'apple-touch-icon.png',
    'web-app-manifest-192x192.png',
    'web-app-manifest-512x512.png',
    'site.webmanifest',
    'favicon.html',
  ].map((n) => `favicon/-/-/- ${n}`),
  ...screenshots,
  ...[16, 32, 64, 128, 256, 512, 1024].map((s) => `logo/-/-/- logo-${s}.png`),
]

describe('end to end', () => {
  it('project config example + logo → 24 files, no metadata, same bytes twice', async () => {
    const a = await run()
    expect(a.errors).toEqual([])
    // 배너 1 + 파비콘 8 + 스크린샷 8 + 로고 7
    expect(a.files).toHaveLength(1 + 8 + 8 + 7)
    const names = a.files.map((f) => `${f.output} ${f.name}`)
    expect(new Set(names).size).toBe(names.length)
    expect([...names].sort()).toEqual([...EXPECTED_NAMES].sort())
    for (const f of a.files) expect(f.bytes.length, f.name).toBeGreaterThan(0)

    const pngs = a.files.filter((f) => f.contentType === 'image/png')
    // 배너 1 + 파비콘 PNG 4 + 스크린샷 8 + 로고 7
    expect(pngs).toHaveLength(1 + 4 + 8 + 7)
    for (const f of pngs) expect(pngChunkTypes(f.bytes)[0], f.name).toBe('IHDR')

    const leaked = pngs.flatMap((f) =>
      pngChunkTypes(f.bytes)
        .filter((t) => FORBIDDEN.includes(t))
        .map((t) => `${f.name}:${t}`),
    )
    expect(leaked).toEqual([])

    const b = await run()
    expect(b.files.map((f) => `${f.output} ${f.name}`)).toEqual(a.files.map((f) => `${f.output} ${f.name}`))
    for (let i = 0; i < a.files.length; i++) {
      expect(Buffer.from(b.files[i]!.bytes).equals(Buffer.from(a.files[i]!.bytes)), a.files[i]!.name).toBe(true)
    }
  }, 120_000)
})
