import { describe, expect, it } from 'vitest'
import sharp from 'sharp'

import { finishImage, pngChunkTypes } from '../src/render/finish.ts'
import type { OutputSpec } from '../src/presets/types.ts'

const transparentPng = () =>
  sharp({ create: { width: 8, height: 8, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .png()
    .toBuffer()
    .then((b) => new Uint8Array(b))

const spec = (over: Partial<OutputSpec> = {}): OutputSpec => ({
  name: 'out',
  width: 8,
  height: 8,
  format: 'png',
  alpha: false,
  ...over,
})

const pixel = async (img: Uint8Array) => {
  const { data, info } = await sharp(img).raw().toBuffer({ resolveWithObject: true })
  return { data, info }
}

describe('finishImage', () => {
  it('flattens alpha onto background', async () => {
    const out = await finishImage(await transparentPng(), spec(), { background: '#ff0000' })
    const meta = await sharp(out).metadata()
    expect(meta.hasAlpha).toBe(false)
    const { data, info } = await pixel(out)
    expect([data[0], data[1], data[2]]).toEqual([255, 0, 0])
    expect(info.channels).toBe(3)

    const white = await finishImage(await transparentPng(), spec())
    const w = await pixel(white)
    expect([w.data[0], w.data[1], w.data[2]]).toEqual([255, 255, 255])
  })

  it('resizes to spec size with cover', async () => {
    const out = await finishImage(await transparentPng(), spec({ width: 16, height: 4, alpha: true }))
    const meta = await sharp(out).metadata()
    expect([meta.width, meta.height]).toEqual([16, 4])
  })

  it('no time or text chunks', async () => {
    const out = await finishImage(await transparentPng(), spec({ alpha: true }))
    const types = pngChunkTypes(out)
    expect(types[0]).toBe('IHDR')
    for (const t of ['tIME', 'tEXt', 'iTXt', 'zTXt', 'eXIf']) expect(types).not.toContain(t)
  })

  it('jpeg output', async () => {
    const out = await finishImage(await transparentPng(), spec({ format: 'jpeg' }))
    expect([out[0], out[1]]).toEqual([0xff, 0xd8])
  })

  it('deterministic', async () => {
    const input = await transparentPng()
    const a = await finishImage(input, spec({ alpha: true }))
    const b = await finishImage(input, spec({ alpha: true }))
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true)
  })
})
