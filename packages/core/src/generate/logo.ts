import sharp from 'sharp'
import type { Sharp } from 'sharp'

import type { ExpandedOutput } from '../expand.ts'
import type { GeneratedFile } from './types.ts'

const TRANSPARENT = { r: 0, g: 0, b: 0, alpha: 0 }

// SVG 는 기본 72dpi 로 래스터화되므로 작은 viewBox 를 키우면 흐려진다. 목표 크기에 맞춰 density 를 올린다.
async function open(source: Uint8Array, target: number): Promise<Sharp> {
  const meta = await sharp(source).metadata()
  if (meta.format !== 'svg') return sharp(source)
  const longest = Math.max(meta.width ?? target, meta.height ?? target)
  return sharp(source, { density: Math.max(72, (72 * target) / longest) })
}

async function resizeAll(source: Uint8Array, out: ExpandedOutput, nameOf: (name: string) => string): Promise<GeneratedFile[]> {
  const files: GeneratedFile[] = []
  for (const spec of out.preset.outputs) {
    const img = (await open(source, Math.max(spec.width, spec.height)))
      .resize(spec.width, spec.height, { fit: 'contain', background: TRANSPARENT })
      .ensureAlpha()
      .png()
    files.push({ name: nameOf(spec.name), bytes: new Uint8Array(await img.toBuffer()), contentType: 'image/png' })
  }
  return files
}

/** 묶음 출력이라 out.output 이 아니라 프리셋의 모든 출력 크기를 만든다. logo-dark 는 자리가 채워졌을 때만. */
export async function generateLogo(out: ExpandedOutput, loadBlob: (hash: string) => Promise<Uint8Array>): Promise<GeneratedFile[]> {
  const files = await resizeAll(await loadBlob(out.images.logo!), out, (name) => name)
  const dark = out.images['logo-dark']
  // 어두운 판은 이름의 첫 조각 뒤에 -dark 를 넣는다(logo-16.png → logo-dark-16.png).
  if (dark !== undefined) files.push(...(await resizeAll(await loadBlob(dark), out, (name) => name.replace(/^[^-.]+/, '$&-dark'))))
  return files
}
