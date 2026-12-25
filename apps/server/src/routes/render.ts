import { MissingGlyphError, parseTemplate, RenderError, renderTemplateOutput, SLOT_PATTERN, TemplateError } from '@mintage/core'
import type { MissingInputs, TemplateDoc } from '@mintage/core'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'
import { requireScope, type AppEnv } from '../auth.ts'
import { apiError } from '../http/shape.ts'
import { buildRenderInput, ComboError } from '../render-input.ts'
import { RenderBusyError, RenderTimeoutError } from '../render-limit.ts'
import { bodyJson, existingProject } from './common.ts'
import { blobHeaders } from './outputs.ts'
import { unknownAssets } from './templates.ts'

/** 미리보기 본문은 템플릿 JSON 과 문구뿐이라 업로드 한도(20 MiB)보다 훨씬 작게 둔다. */
export const RENDER_BODY_LIMIT = 1024 * 1024

const RenderBody = z.object({
  template: z.unknown(),
  profile: z.string(),
  shot: z.string().optional(),
  locale: z.string().optional(),
  device: z.string().optional(),
  vars: z.record(z.string(), z.string()).optional(),
  sources: z.record(z.string(), z.string()).optional(),
})

/**
 * `slot:<a>,var:<b>` — 빠진 원본 자리와 문구. 없으면 undefined(헤더를 싣지 않는다).
 * 이름은 퍼센트 인코딩한다: 템플릿의 자리·변수 이름은 아무 문자열이나 되므로 한글·줄바꿈이 그대로 들어가면 헤더 값이 될 수 없어 500 이 나고, `,`·`:` 는 모양을 깬다.
 */
function missingHeader(missing: MissingInputs): string | undefined {
  const parts = [...missing.slots.map((s) => `slot:${encodeURIComponent(s)}`), ...missing.vars.map((v) => `var:${encodeURIComponent(v)}`)]
  return parts.length > 0 ? parts.join(',') : undefined
}

export function renderRoutes(): Hono<AppEnv> {
  const app = new Hono<AppEnv>()

  // 저장되지 않은 초안을 고른 조합의 실제 원본·문구로 그린다. 작업 큐와 같은 입력 조립·렌더·마무리이고 미리보기만 { preview: true }.
  // 결과는 캐시하지 않는다.
  app.post(
    '/:p/render',
    requireScope('push', 'project'),
    existingProject,
    bodyLimit({
      maxSize: RENDER_BODY_LIMIT,
      onError: (c) => apiError(c, 413, 'payload_too_large', `템플릿이 너무 큽니다. ${RENDER_BODY_LIMIT} 바이트까지 보낼 수 있습니다`),
    }),
    async (c) => {
      const project = c.req.param('p')
      const parsed = RenderBody.safeParse(await bodyJson(c))
      if (!parsed.success) {
        return apiError(c, 400, 'invalid_request', '본문은 { template, profile, shot?, locale?, device?, vars?, sources? }이어야 합니다')
      }
      const { template, vars, sources, ...combo } = parsed.data
      // 자리·원본 이름은 설정과 같은 규칙이다. 이름은 이 프로젝트의 원본 목록에서만 찾으므로 다른 프로젝트로 새지 않는다.
      const badSources = Object.entries(sources ?? {})
        .filter(([slot, name]) => !SLOT_PATTERN.test(slot) || !SLOT_PATTERN.test(name))
        .map(([slot, name]) => ({ path: `sources.${slot}`, message: `슬롯이나 원본 이름이 올바르지 않습니다: ${slot} → ${name}` }))
      if (badSources.length > 0) return apiError(c, 422, 'invalid_sources', '원본 매핑이 올바르지 않습니다', badSources)
      let doc: TemplateDoc
      try {
        doc = parseTemplate(template)
      } catch (e) {
        if (!(e instanceof TemplateError)) throw e
        const issues = e.issues.map((i) => ({ ...i, path: i.path === '' ? 'template' : `template.${i.path}` }))
        return apiError(c, 422, 'invalid_template', '템플릿이 올바르지 않습니다', issues)
      }
      const org = c.get('org')
      // 저장과 같은 규칙: 이 프로젝트에 없는 자산을 가리키면 그리기 전에 거부한다.
      const assetIssues = (await org.run((t) => unknownAssets(t, project, doc))).map((i) => ({ ...i, path: `template.${i.path}` }))
      if (assetIssues.length > 0) return apiError(c, 422, 'invalid_template', '템플릿이 올바르지 않습니다', assetIssues)

      try {
        const { file, missing } = await c.get('deps').renderLimiter.run(async () => {
          const { out, input } = await buildRenderInput(org, project, combo, { template: doc, ...(vars ? { vars } : {}) }, sources)
          return renderTemplateOutput(out, { ...input, preview: true })
        })
        const header = missingHeader(missing)
        return new Response(file.bytes as Uint8Array<ArrayBuffer>, {
          headers: { ...blobHeaders(file.contentType), 'cache-control': 'no-store', ...(header ? { 'x-mintage-missing': header } : {}) },
        })
      } catch (e) {
        if (e instanceof RenderBusyError) return apiError(c, 503, 'busy', '미리보기 요청이 많습니다. 잠시 뒤에 다시 시도하세요')
        if (e instanceof RenderTimeoutError) return apiError(c, 504, 'render_timeout', e.message)
        if (e instanceof ComboError) return apiError(c, 422, 'invalid_combo', e.message)
        if (e instanceof MissingGlyphError) return apiError(c, 422, 'missing_glyph', e.message)
        if (e instanceof RenderError) return apiError(c, 422, 'render_failed', e.message)
        throw e
      }
    },
  )

  return app
}
