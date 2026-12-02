import {
  dataUrlToSvg,
  generateFaviconFiles,
  generateFaviconHtml,
  initFaviconIconSettings,
  stringToSvg,
} from '@realfavicongenerator/generate-favicon'
import type { FaviconSettings } from '@realfavicongenerator/generate-favicon'
import { getNodeImageAdapter } from '@realfavicongenerator/image-adapter-node'
import sharp from 'sharp'

import type { ExpandedOutput } from '../expand.ts'
import { contentTypeOf } from './types.ts'
import type { GeneratedFile } from './types.ts'

async function toBytes(value: string | Buffer | Blob): Promise<Uint8Array> {
  if (typeof value === 'string') return new TextEncoder().encode(value)
  if (value instanceof Blob) return new Uint8Array(await value.arrayBuffer())
  return new Uint8Array(value)
}

/** 파일 이름은 생성기가 정한 그대로 쓰고, 넣을 HTML 태그 조각을 favicon.html 로 더한다. */
export async function generateFavicon(out: ExpandedOutput, loadBlob: (hash: string) => Promise<Uint8Array>): Promise<GeneratedFile[]> {
  const source = await loadBlob(out.images.icon!)
  const adapter = await getNodeImageAdapter()
  const meta = await sharp(source).metadata()
  const icon =
    meta.format === 'svg'
      ? stringToSvg(new TextDecoder().decode(source), adapter)
      : // bitmapToSvg 는 브라우저의 FileReader 를 쓴다. 라이브러리의 Node 로더처럼 data URL 로 넘긴다.
        await dataUrlToSvg(`data:image/png;base64,${(await sharp(source).png().toBuffer()).toString('base64')}`, adapter)

  const settings: FaviconSettings = { icon: initFaviconIconSettings(), path: '/', skipMetadataInjection: true }
  const generated = await generateFaviconFiles({ icon }, settings, adapter)
  const { markups } = generateFaviconHtml(settings)

  const files: GeneratedFile[] = []
  for (const [name, value] of Object.entries(generated)) {
    files.push({ name, bytes: await toBytes(value), contentType: contentTypeOf(name) })
  }
  files.push({ name: 'favicon.html', bytes: new TextEncoder().encode(`${markups.join('\n')}\n`), contentType: 'text/html' })
  return files.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
}
