import type { ExpandedOutput } from '../expand.ts'
import type { FontSet } from '../fonts.ts'
import { finishImage } from '../render/finish.ts'
import { renderTemplate } from '../render/template.ts'
import type { TemplateDoc } from '../template/schema.ts'
import { generateFavicon } from './favicon.ts'
import { generateLogo } from './logo.ts'

export type GeneratedFile = { name: string; bytes: Uint8Array; contentType: string }

/** templates 는 내장 + 프로젝트 업로드분(키 `builtin/…` 또는 `project/<이름>`). */
export type GenerateContext = { loadBlob(hash: string): Promise<Uint8Array>; fonts: FontSet; templates: Record<string, TemplateDoc> }

const CONTENT_TYPES: Record<string, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  webmanifest: 'application/manifest+json',
  html: 'text/html',
}

export function contentTypeOf(name: string): string {
  const ext = /\.([^./]+)$/.exec(name)?.[1]?.toLowerCase() ?? ''
  const type = CONTENT_TYPES[ext]
  if (!type) throw new Error(`알 수 없는 확장자입니다: ${name}`)
  return type
}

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
    // 언어 축이 없는 출력은 글꼴 표의 공통('*') 항목으로 고른다.
    locale: out.key.locale ?? '*',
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
      return generateLogo(out, ctx.loadBlob)
    case 'favicon':
      return generateFavicon(out, ctx.loadBlob)
  }
}
