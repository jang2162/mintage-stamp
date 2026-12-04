import type { Preset, PresetRegistry } from './presets/types.ts'
import type { ProfileConfig, ProjectConfig } from './project-config.ts'
import { templateSlots } from './template/schema.ts'
import type { TemplateDoc } from './template/schema.ts'
import { templateFor } from './template/select.ts'

/**
 * 프로필 단위로 본 템플릿 id(장의 template 은 보지 않는다). 프로필이 적지 않으면 프리셋의 기본 템플릿, 템플릿 종류가 아니면 null.
 * 조합(장)마다 고를 때는 templateFor 를 쓴다.
 */
export function profileTemplateId(profile: ProfileConfig, preset: Preset): string | null {
  return templateFor(profile, undefined, preset) ?? null
}

/**
 * 생성기가 읽는 템플릿 자리. 템플릿이 아닌 종류는 고정된 자리를 읽고(파비콘 icon, 로고 logo),
 * logo-dark 는 있으면 쓰는 자리라 optional 이다.
 */
export function presetSlots(preset: Preset, template: TemplateDoc | undefined): { slot: string; optional?: boolean }[] {
  if (preset.kind === 'favicon') return [{ slot: 'icon' }]
  if (preset.kind === 'resize') return [{ slot: 'logo' }, { slot: 'logo-dark', optional: true }]
  return template ? templateSlots(template).map((slot) => ({ slot })) : []
}

/** 템플릿 자리를 원본 자리 이름으로: 장의 매핑 → 프로필의 매핑 → 자리 이름 그대로. */
export function sourceRef(slot: string, mapping: Record<string, string>): string {
  return mapping[slot] ?? slot
}

/**
 * 원본 자리의 어느 판을 쓸지: 그 언어 → 공통 판('*') → 기본 언어. 없으면 undefined.
 * 전개와 「비어 있는 조합」 계산이 같은 순서를 쓴다.
 */
export function pickSourceLocale(entry: Record<string, string> | undefined, lang: string, defaultLocale: string): string | undefined {
  if (!entry) return undefined
  return [lang, '*', defaultLocale].find((l) => Object.hasOwn(entry, l))
}

/**
 * 설정이 꼭 있어야 하는 원본 자리와 그것을 쓰는 프로필(이름순). 전개(expand)와 같은 규칙이다 —
 * 모르는 프리셋·템플릿의 프로필은 전개가 오류로 알리므로 여기서는 자리를 더하지 않는다. optional 자리는 넣지 않는다.
 */
export function requiredSourceSlots(
  project: ProjectConfig,
  presets: PresetRegistry,
  templates: Record<string, TemplateDoc>,
): { slot: string; profiles: string[] }[] {
  const users = new Map<string, Set<string>>()
  for (const [name, profile] of Object.entries(project.profiles)) {
    const preset = presets.get(profile.preset)
    if (!preset) continue
    for (const shot of profile.shots ?? [undefined]) {
      const templateId = templateFor(profile, shot, preset)
      const slots = presetSlots(preset, templateId !== undefined ? templates[templateId] : undefined).filter((s) => !s.optional)
      const mapping: Record<string, string> = { ...profile.sources, ...shot?.sources }
      for (const { slot } of slots) {
        const ref = sourceRef(slot, mapping)
        users.set(ref, (users.get(ref) ?? new Set()).add(name))
      }
    }
  }
  return [...users.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([slot, profiles]) => ({ slot, profiles: [...profiles].sort() }))
}
