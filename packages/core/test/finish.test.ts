import { crc32 } from 'node:zlib'

import sharp from 'sharp'
import { describe, expect, it } from 'vitest'

import { finishImage, pngChunkTypes } from '../src/render/finish.ts'
import type { OutputSpec } from '../src/presets/types.ts'

const transparentPng = () =>
  sharp({ create: { width: 8, height: 8, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .png()
    .toBuffer()
    .then((b) => new Uint8Array(b))

// IHDR 바로 뒤에 메타데이터 청크를 끼워 넣는다. sharp 가 무엇을 쓰든 입력에 메타데이터가 있음을 보장한다.
function withChunks(png: Uint8Array, chunks: [string, Uint8Array][]): Uint8Array {
  const ihdrEnd = 8 + 12 + new DataView(png.buffer, png.byteOffset).getUint32(8)
  const encoded = chunks.map(([type, data]) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const chunk = Buffer.alloc(12 + data.length)
    chunk.writeUInt32BE(data.length, 0)
    body.copy(chunk, 4)
    chunk.writeUInt32BE(crc32(body), 8 + data.length)
    return chunk
  })
  return new Uint8Array(Buffer.concat([png.subarray(0, ihdrEnd), ...encoded, png.subarray(ihdrEnd)]))
}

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

  it('strips metadata chunks present in the input', async () => {
    const exif = Buffer.from('MM\0\x2a\0\0\0\x08\0\0', 'latin1')
    const input = withChunks(await transparentPng(), [
      ['tEXt', Buffer.from('Comment\0secret', 'latin1')],
      ['eXIf', exif],
    ])
    const before = pngChunkTypes(input)
    expect(before).toContain('tEXt')
    expect(before).toContain('eXIf')
    // 입력이 유효한 PNG 로 읽히는지 먼저 확인한다(잘못 만든 입력이면 아래 단언이 의미가 없다).
    expect((await sharp(input).metadata()).width).toBe(8)

    const out = await finishImage(input, spec({ alpha: true }))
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
