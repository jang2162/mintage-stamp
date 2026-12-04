import type { ExpandedOutput } from '../expand.ts'
import type { FontSet } from '../fonts.ts'
import { finishImage } from '../render/finish.ts'
import { renderTemplate } from '../render/template.ts'
import type { MissingInputs, RenderInput } from '../render/template.ts'
import { templateAssets } from '../template/schema.ts'
import type { TemplateDoc } from '../template/schema.ts'
import { generateFavicon } from './favicon.ts'
import { generateLogo } from './logo.ts'
import { contentTypeOf } from './types.ts'
import type { GeneratedFile } from './types.ts'

export type { GeneratedFile } from './types.ts'

/**
 * templates 는 내장 + 프로젝트 업로드분(키 `builtin/…` 또는 `project/<이름>`).
 * loadAsset 은 템플릿의 이미지 레이어가 asset 으로 가리키는 그림(그 프로젝트 자산)을 읽는다.
 */
export type GenerateContext = {
  loadBlob(hash: string): Promise<Uint8Array>
  loadAsset(hash: string): Promise<{ bytes: Uint8Array; contentType: string }>
  fonts: FontSet
  templates: Record<string, TemplateDoc>
}

/** 편집기 미리보기가 저장 전 초안을 그릴 때 덮는 값. 작업 큐는 주지 않는다. */
export type RenderOverrides = { template?: TemplateDoc; vars?: Record<string, string> }

/**
 * 전개된 템플릿 출력 하나를 그릴 입력. 작업 큐와 미리보기가 이 한 곳에서 입력을 조립한다.
 * 이미지 자리는 전개가 해석한 원본만 싣는다 — 빠진 자리는 렌더러가 다룬다(미리보기면 자리표시, 아니면 오류).
 */
export async function templateRenderInput(
  out: ExpandedOutput,
  ctx: GenerateContext,
  overrides: RenderOverrides = {},
): Promise<RenderInput> {
  const doc = overrides.template ?? (out.templateId !== null ? ctx.templates[out.templateId] : undefined)
  if (!doc) throw new Error(`알 수 없는 템플릿입니다: ${out.templateId}`)
  const images: Record<string, Uint8Array> = {}
  for (const [slot, hash] of Object.entries(out.images)) images[slot] = await ctx.loadBlob(hash)
  const assets: NonNullable<RenderInput['assets']> = {}
  for (const hash of templateAssets(doc)) assets[hash] = await ctx.loadAsset(hash)
  return {
    doc,
    width: out.output.width,
    height: out.output.height,
    images,
    vars: { ...out.vars, ...overrides.vars },
    locale: out.locale,
    fonts: ctx.fonts,
    assets,
    ...(out.device ? { device: out.device } : {}),
  }
}

/** 그리기 + 출력 형식 마무리. 산출물 파일과 미리보기 응답이 같은 바이트가 되도록 둘 다 이것만 부른다. */
export async function renderTemplateOutput(
  out: ExpandedOutput,
  input: RenderInput,
): Promise<{ file: GeneratedFile; missing: MissingInputs }> {
  const { png: rendered, missing } = await renderTemplate(input)
  const bytes = await finishImage(rendered, out.output, out.background !== undefined ? { background: out.background } : {})
  const name = /\.[^/.]+$/.test(out.output.name) ? out.output.name : `${out.output.name}.${out.output.format}`
  return { file: { name, bytes, contentType: contentTypeOf(`x.${out.output.format}`) }, missing }
}

async function generateTemplate(out: ExpandedOutput, ctx: GenerateContext): Promise<GeneratedFile[]> {
  const { file } = await renderTemplateOutput(out, await templateRenderInput(out, ctx))
  return [file]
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
