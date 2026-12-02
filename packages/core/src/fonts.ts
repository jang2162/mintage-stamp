import { readFile } from 'node:fs/promises'

import * as fontkit from 'fontkit'

import { sha256Hex } from './hash.ts'
import type { FontRef } from './template/schema.ts'

export type FontFace = { name: string; weight: number; style: 'normal' | 'italic'; data: Uint8Array; hash: string }

export class FontError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'FontError'
  }
}

export class MissingGlyphError extends Error {
  readonly chars: string[]
  readonly fonts: string[]
  constructor(chars: string[], fonts: string[]) {
    super(`글꼴 ${fonts.join(', ')} 에 없는 글자: ${chars.join(' ')}`)
    this.name = 'MissingGlyphError'
    this.chars = chars
    this.fonts = fonts
  }
}

function magic(data: Uint8Array): string {
  return String.fromCharCode(...data.subarray(0, 4))
}

// ttf(0x00010000·'true')·otf('OTTO')·woff('wOFF') 만 받는다.
const ACCEPTED_MAGIC = new Set(['\x00\x01\x00\x00', 'true', 'OTTO', 'wOFF'])

function openFont(data: Uint8Array): fontkit.Font {
  const m = magic(data)
  if (m === 'wOF2') throw new FontError('woff2 is not supported')
  if (!ACCEPTED_MAGIC.has(m)) throw new FontError('unsupported font format (ttf, otf, woff only)')
  return fontkit.create(data)
}

export function parseFontFile(name: string, data: Uint8Array): FontFace {
  const font = openFont(data)
  const os2 = font['OS/2']
  const italic = os2 ? os2.fsSelection.italic || os2.fsSelection.oblique : font.italicAngle !== 0
  return { name, weight: os2?.usWeightClass ?? 400, style: italic ? 'italic' : 'normal', data, hash: sha256Hex(data) }
}

const BUNDLED = [
  ['Regular', 400],
  ['Medium', 500],
  ['SemiBold', 600],
  ['Bold', 700],
  ['ExtraBold', 800],
] as const

export async function loadBundledFonts(): Promise<FontFace[]> {
  const base = new URL('./dist/public/static/', import.meta.resolve('pretendard/package.json'))
  return Promise.all(
    BUNDLED.map(async ([file, weight]) => {
      const data = new Uint8Array(await readFile(new URL(`Pretendard-${file}.otf`, base)))
      return { ...parseFontFile('Pretendard', data), weight, style: 'normal' as const }
    }),
  )
}

export class FontSet {
  readonly #faces: FontFace[]
  readonly #parsed = new Map<string, fontkit.Font[]>()

  constructor(faces: FontFace[]) {
    this.#faces = [...faces]
  }

  faces(): FontFace[] {
    return [...this.#faces]
  }

  resolve(ref: FontRef, locale: string): string[] {
    if (typeof ref === 'string') return [ref]
    if (Array.isArray(ref)) return [...ref]
    const picked = ref[locale] ?? ref['*']
    if (picked === undefined) throw new FontError(`언어 ${locale} 에 쓸 글꼴이 없습니다`)
    return typeof picked === 'string' ? [picked] : [...picked]
  }

  #fontsNamed(name: string): fontkit.Font[] {
    let fonts = this.#parsed.get(name)
    if (!fonts) {
      fonts = this.#faces.filter((f) => f.name === name).map((f) => openFont(f.data))
      if (fonts.length === 0) throw new FontError(`글꼴 ${name} 이 없습니다`)
      this.#parsed.set(name, fonts)
    }
    return fonts
  }

  assertCovers(text: string, names: string[]): void {
    const fonts = names.flatMap((n) => this.#fontsNamed(n))
    const missing: string[] = []
    for (const ch of new Set(text)) {
      if (/\s/u.test(ch)) continue
      const cp = ch.codePointAt(0)!
      if (!fonts.some((f) => f.hasGlyphForCodePoint(cp))) missing.push(ch)
    }
    if (missing.length > 0) throw new MissingGlyphError(missing, [...names])
  }
}
