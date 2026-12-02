import { posix } from 'node:path'

import type { ExpandedOutput } from '../expand.ts'
import type { FontSet } from '../fonts.ts'
import { finishImage } from '../render/finish.ts'
import { renderTemplate } from '../render/template.ts'
import type { TemplateDoc } from '../template/schema.ts'
import { generateFavicon } from './favicon.ts'
import { generateLogo } from './logo.ts'
import { contentTypeOf } from './types.ts'
import type { GeneratedFile } from './types.ts'

export type { GeneratedFile } from './types.ts'

/** templates 는 내장 + 프로젝트 업로드분(키 `builtin/…` 또는 `project/<이름>`). */
export type GenerateContext = { loadBlob(hash: string): Promise<Uint8Array>; fonts: FontSet; templates: Record<string, TemplateDoc> }

async function generateTemplate(out: ExpandedOutput, ctx: GenerateContext): Promise<GeneratedFile[]> {
  const doc = out.templateId !== null ? ctx.templates[out.templateId] : undefined
  if (!doc) throw new Error(`알 수 없는 템플릿입니다: ${out.templateId}`)
  const images: Record<string, Uint8Array> = {}
  for (const [slot, hash] of Object.entries(out.images)) images[slot] = await ctx.loadBlob(hash)
  const rendered = await renderTemplate({
    doc,
    width: out.output.width,
    height: out.output.height,
    images,
    vars: out.vars,
    locale: out.locale,
    fonts: ctx.fonts,
    ...(out.device ? { device: out.device } : {}),
  })
  const bytes = await finishImage(rendered, out.output, out.background !== undefined ? { background: out.background } : {})
  return [{ name: out.outPath, bytes, contentType: contentTypeOf(`x.${out.output.format}`) }]
}

export async function generateOutput(out: ExpandedOutput, ctx: GenerateContext): Promise<GeneratedFile[]> {
  if (out.error) throw new Error(`전개 오류가 있는 출력은 만들 수 없습니다: ${out.error}`)
  switch (out.preset.kind) {
    case 'template':
      return generateTemplate(out, ctx)
    case 'resize':
      return underOutPath(out, await generateLogo(out, ctx.loadBlob))
    case 'favicon':
      return underOutPath(out, await generateFavicon(out, ctx.loadBlob))
  }
}

// 묶음 생성기는 파일 이름만 정한다. 서버와 CLI 가 각자 잇지 않도록 레포 기준 경로로 바꿔 돌려준다.
function underOutPath(out: ExpandedOutput, files: GeneratedFile[]): GeneratedFile[] {
  return files.map((f) => ({ ...f, name: posix.join(out.outPath, f.name) }))
}
