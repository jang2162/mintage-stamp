import { readFileSync } from 'node:fs'

import sharp from 'sharp'

import example from './fixtures/project-config.example.json' with { type: 'json' }
import { expandProfile } from '../src/expand.ts'
import type { ExpandedOutput, SourceIndex } from '../src/expand.ts'
import { FontSet, loadBundledFonts } from '../src/fonts.ts'
import { generateOutput } from '../src/generate/index.ts'
import type { GenerateContext, GeneratedFile } from '../src/generate/index.ts'
import { parseProjectConfig } from '../src/project-config.ts'
import { pngChunkTypes } from '../src/render/finish.ts'
import { builtinPresets } from '../src/presets/data.ts'
import { builtinTemplates } from '../src/template/builtin.ts'

const fixture = (p: string) => new Uint8Array(readFileSync(new URL(`./fixtures/${p}`, import.meta.url)))

const blobs: Record<string, Uint8Array> = {
  'h-logo-svg': fixture('images/logo.svg'),
  'h-logo-png': fixture('images/logo.png'),
  'h-screen': fixture('images/screen-portrait.png'),
}

const ctx: GenerateContext = {
  loadBlob: async (hash) => {
    const blob = blobs[hash]
    if (!blob) throw new Error(`no blob ${hash}`)
    return blob
  },
  loadAsset: async (hash) => {
    throw new Error(`no asset ${hash}`)
  },
  fonts: new FontSet(await loadBundledFonts()),
  templates: builtinTemplates,
}

function bundle(presetId: string, images: Record<string, string>): ExpandedOutput {
  const preset = builtinPresets.get(presetId)!
  return {
    key: { profile: presetId, shot: null, device: null, locale: null },
    locale: 'ko',
    preset,
    output: { ...preset.outputs[0]! },
    templateId: null,
    images,
    vars: {},
    bundle: true,
    localeDir: null,
    format: null,
    fingerprint: 'f',
    notes: [],
  }
}

const FORBIDDEN = ['tIME', 'tEXt', 'iTXt', 'zTXt', 'eXIf']

function metadataChunks(files: GeneratedFile[]): string[] {
  return files
    .filter((f) => f.name.endsWith('.png'))
    .flatMap((f) =>
      pngChunkTypes(f.bytes)
        .filter((t) => FORBIDDEN.includes(t))
        .map((t) => `${f.name}:${t}`),
    )
}

async function size(bytes: Uint8Array): Promise<[number, number]> {
  const meta = await sharp(bytes).metadata()
  return [meta.width!, meta.height!]
}

describe('generateOutput', () => {
  it('accepts svg and png sources', async () => {
    for (const hash of ['h-logo-svg', 'h-logo-png']) {
      const files = await generateOutput(bundle('logo', { logo: hash }), ctx)
      expect(files).toHaveLength(7)
      expect(files.every((f) => f.contentType === 'image/png')).toBe(true)
      const big = files.find((f) => f.name === 'logo-512.png')!
      expect(await size(big.bytes)).toEqual([512, 512])
      const meta = await sharp(big.bytes).metadata()
      expect(meta.hasAlpha).toBe(true)
      expect(metadataChunks(files)).toEqual([])
    }
  })

  it('logo-dark slot adds dark files', async () => {
    const files = await generateOutput(bundle('logo', { logo: 'h-logo-svg', 'logo-dark': 'h-logo-png' }), ctx)
    expect(files).toHaveLength(14)
    expect(files.map((f) => f.name)).toContain('logo-dark-1024.png')
  })

  it('logo file names come from the preset output names', async () => {
    const out = bundle('logo', { logo: 'h-logo-svg', 'logo-dark': 'h-logo-png' })
    out.preset = { ...out.preset, outputs: [{ name: 'mark-small.png', width: 16, height: 16, format: 'png', alpha: true }] }
    const files = await generateOutput(out, ctx)
    expect(files.map((f) => f.name)).toEqual(['mark-small.png', 'mark-dark-small.png'])
  })

  it('favicon bundle', async () => {
    const files = await generateOutput(bundle('favicon', { icon: 'h-logo-svg' }), ctx)
    expect(new Set(files.map((f) => f.name))).toEqual(
      new Set([
        'favicon.ico',
        'favicon.svg',
        'favicon-96x96.png',
        'apple-touch-icon.png',
        'web-app-manifest-192x192.png',
        'web-app-manifest-512x512.png',
        'site.webmanifest',
        'favicon.html',
      ]),
    )
    const html = new TextDecoder().decode(files.find((f) => f.name === 'favicon.html')!.bytes)
    expect(html).toContain('<link rel="icon"')
    const types = Object.fromEntries(files.map((f) => [f.name, f.contentType]))
    expect(types['favicon.ico']).toBe('image/x-icon')
    expect(types['favicon.svg']).toBe('image/svg+xml')
    expect(types['site.webmanifest']).toBe('application/manifest+json')
    expect(types['favicon.html']).toBe('text/html')
    expect(metadataChunks(files)).toEqual([])
  })

  it('favicon accepts png source', async () => {
    const files = await generateOutput(bundle('favicon', { icon: 'h-logo-png' }), ctx)
    expect(files.map((f) => f.name)).toContain('favicon.ico')
    expect(metadataChunks(files)).toEqual([])
  })

  it('favicon deterministic', async () => {
    const a = await generateOutput(bundle('favicon', { icon: 'h-logo-svg' }), ctx)
    const b = await generateOutput(bundle('favicon', { icon: 'h-logo-svg' }), ctx)
    expect(a.map((f) => f.name)).toEqual(b.map((f) => f.name))
    for (let i = 0; i < a.length; i++) expect(Buffer.from(a[i]!.bytes).equals(Buffer.from(b[i]!.bytes))).toBe(true)
  })

  it('template output goes through finish', async () => {
    const manifest = parseProjectConfig(structuredClone(example), builtinPresets, { templateNames: [] })
    const sources: SourceIndex = { 'screen-home': { '*': 'h-screen' }, 'screen-list': { '*': 'h-screen' } }
    const outs = expandProfile('appstore', manifest, sources, {
      presets: builtinPresets,
      templates: builtinTemplates,
      fontHashes: [],
    })
    const out = outs.find((o) => o.key.device === 'iphone-6.9' && o.key.locale === 'ko' && o.key.shot === 'home')!
    const files = await generateOutput(out, ctx)
    expect(files).toHaveLength(1)
    expect(files[0]!.name).toBe('screenshot.png')
    expect(files[0]!.contentType).toBe('image/png')
    const meta = await sharp(files[0]!.bytes).metadata()
    expect(meta.hasAlpha).toBe(false)
    expect([meta.width, meta.height]).toEqual([out.output.width, out.output.height])
  })

  it('template file name keeps an existing extension', async () => {
    const manifest = parseProjectConfig(structuredClone(example), builtinPresets, { templateNames: [] })
    const [out] = expandProfile(
      'readme-banner',
      manifest,
      { logo: { '*': 'h-logo-png' } },
      {
        presets: builtinPresets,
        templates: builtinTemplates,
        fontHashes: [],
      },
    )
    expect(out!.output.name).toBe('readme-banner.png')
    const files = await generateOutput(out!, ctx)
    expect(files.map((f) => f.name)).toEqual(['readme-banner.png'])
  })
})
