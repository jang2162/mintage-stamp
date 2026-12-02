import { readFileSync } from 'node:fs'

import example from './fixtures/manifest.example.json' with { type: 'json' }
import {
  builtinPresets,
  builtinTemplates,
  expandManifest,
  FontSet,
  generateOutput,
  loadBundledFonts,
  parseManifest,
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

async function run(): Promise<{ errors: string[]; files: GeneratedFile[] }> {
  const fonts = await loadBundledFonts()
  const ctx: GenerateContext = {
    loadBlob: async (hash) => {
      const blob = blobs.get(hash)
      if (!blob) throw new Error(`no blob ${hash}`)
      return blob
    },
    fonts: new FontSet(fonts),
    templates: builtinTemplates,
  }
  const manifest = parseManifest(structuredClone(example), builtinPresets)
  const outs = expandManifest(manifest, sources, {
    presets: builtinPresets,
    templates: builtinTemplates,
    fontHashes: fonts.map((f) => f.hash),
  })
  const errors = outs.flatMap((o) => (o.error ? [o.error] : []))
  const files: GeneratedFile[] = []
  for (const out of outs.filter((o) => !o.error)) files.push(...(await generateOutput(out, ctx)))
  return { errors, files }
}

describe('end to end', () => {
  it('manifest example → 17 files, no metadata, same bytes twice', async () => {
    const a = await run()
    expect(a.errors).toEqual([])
    expect(a.files).toHaveLength(1 + 8 + 8)

    const leaked = a.files
      .filter((f) => f.contentType === 'image/png')
      .flatMap((f) =>
        pngChunkTypes(f.bytes)
          .filter((t) => FORBIDDEN.includes(t))
          .map((t) => `${f.name}:${t}`),
      )
    expect(leaked).toEqual([])

    const b = await run()
    expect(b.files.map((f) => f.name)).toEqual(a.files.map((f) => f.name))
    for (let i = 0; i < a.files.length; i++) {
      expect(Buffer.from(b.files[i]!.bytes).equals(Buffer.from(a.files[i]!.bytes)), a.files[i]!.name).toBe(true)
    }
  }, 120_000)
})
