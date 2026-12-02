import sharp from 'sharp'

import type { OutputSpec } from '../presets/types.ts'

// sharp 는 withMetadata 를 부르지 않으면 EXIF·텍스트·time 청크를 쓰지 않는다. 일부러 부르지 않는다.
export async function finishImage(input: Uint8Array, spec: OutputSpec, opts: { background?: string } = {}): Promise<Uint8Array> {
  let img = sharp(input)
  const meta = await img.metadata()
  if (meta.width !== spec.width || meta.height !== spec.height) {
    img = img.resize(spec.width, spec.height, { fit: 'cover' })
  }
  if (!spec.alpha) img = img.flatten({ background: opts.background ?? '#ffffff' })
  img = spec.format === 'jpeg' ? img.jpeg() : img.png()
  return new Uint8Array(await img.toBuffer())
}

/** PNG 청크 타입을 순서대로 돌려준다. 테스트와 서버 검증용. */
export function pngChunkTypes(png: Uint8Array): string[] {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  const types: string[] = []
  let pos = 8
  while (pos + 8 <= png.length) {
    const len = view.getUint32(pos)
    types.push(String.fromCharCode(png[pos + 4]!, png[pos + 5]!, png[pos + 6]!, png[pos + 7]!))
    pos += 12 + len
  }
  return types
}
