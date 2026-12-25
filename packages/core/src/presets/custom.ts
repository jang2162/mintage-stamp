import { z } from 'zod'
import { LOCALE_PATTERN } from '../locale.ts'
import { ConfigError, MAX_CUSTOM_SIDE, SLOT_PATTERN, SLOT_RULE, zodIssues } from '../project-config.ts'
import { COLOR_RULE, isCssColor } from '../template/color.ts'
import type { Preset, PresetRegistry } from './types.ts'

/** 사용자 프리셋에서 사람이 정하는 부분. id·kind·version·target 은 서버가 정한다. */
export type PresetDef = Omit<Preset, 'id' | 'kind' | 'version' | 'target'>

export const CUSTOM_PRESET_PREFIX = 'custom/'

const side = z.number().int().min(1).max(MAX_CUSTOM_SIDE)
const slotName = z.string().regex(SLOT_PATTERN, SLOT_RULE)

const outputSchema = z.strictObject({
  // 파일 이름의 바탕이 되므로 자리 이름 규칙으로 경로 문자를 막는다.
  name: slotName,
  width: side,
  height: side,
  format: z.enum(['png', 'jpeg']),
  alpha: z.boolean(),
})

const deviceSchema = z.strictObject({
  title: z.string().min(1),
  width: side,
  height: side,
  // 기기 틀이 없는 이미지도 기기로 크기를 나열할 수 있다. 렌더러는 frame 값이 있어야 하므로 틀 없음으로 채운다.
  frame: z
    .strictObject({ radius: z.number().min(0), bezel: z.number().min(0), color: z.string().refine(isCssColor, COLOR_RULE) })
    .default({ radius: 0, bezel: 0, color: '#000000' }),
})

const presetDefSchema = z
  .strictObject({
    title: z.string().min(1),
    localized: z.boolean(),
    outputs: z.array(outputSchema).min(1),
    devices: z.record(slotName, deviceSchema).optional(),
    defaultTemplate: z.string().min(1).optional(),
    constraints: z
      .strictObject({ minCount: z.number().int().min(0).optional(), maxCount: z.number().int().min(1).optional() })
      .refine((c) => c.minCount === undefined || c.maxCount === undefined || c.minCount <= c.maxCount, {
        message: 'minCount는 maxCount보다 클 수 없습니다',
      })
      .optional(),
    localeMap: z
      .record(z.string().regex(LOCALE_PATTERN, '언어 코드가 올바르지 않습니다. 예: ko, en, zh-Hant'), z.string().min(1))
      .optional(),
    sources: z
      .array(
        z.strictObject({
          url: z.string().regex(/^https?:\/\/\S+$/, 'http(s) 주소여야 합니다'),
          checkedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD 형식이어야 합니다'),
        }),
      )
      .default([]),
  })
  .superRefine((d, ctx) => {
    // 같은 이름이면 한 산출물 안에서 파일이 겹친다.
    const seen = new Set<string>()
    d.outputs.forEach((o, i) => {
      if (seen.has(o.name)) ctx.addIssue({ code: 'custom', path: ['outputs', i, 'name'], message: `출력 이름이 겹칩니다: ${o.name}` })
      seen.add(o.name)
    })
  })

/** 사용자 프리셋 본문을 검증한다. 엄격하다(모르는 키 거부). 실패는 ConfigError. */
export function parsePresetDef(json: unknown): PresetDef {
  const parsed = presetDefSchema.safeParse(json)
  if (!parsed.success) throw new ConfigError(zodIssues(parsed.error), '프리셋')
  return parsed.data
}

export function toPreset(name: string, def: PresetDef, version: number): Preset {
  return { ...def, id: CUSTOM_PRESET_PREFIX + name, kind: 'template', target: 'custom', version }
}

/** 내장 뒤에 사용자 프리셋을 붙인다. 사용자 프리셋은 custom/ 이름만 가지므로 내장을 가릴 수 없다. */
export function mergeRegistry(builtin: PresetRegistry, custom: Preset[]): PresetRegistry {
  const byId = new Map<string, Preset>()
  for (const p of custom) {
    if (!p.id.startsWith(CUSTOM_PRESET_PREFIX)) throw new Error(`사용자 프리셋 ID는 ${CUSTOM_PRESET_PREFIX}로 시작해야 합니다: ${p.id}`)
    byId.set(p.id, p)
  }
  return {
    get: (id) => (id.startsWith(CUSTOM_PRESET_PREFIX) ? byId.get(id) : builtin.get(id)),
    list: () => [...builtin.list(), ...byId.values()],
  }
}
