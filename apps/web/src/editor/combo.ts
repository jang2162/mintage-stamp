import { templateUsers, type PresetRegistry, type ProjectConfig } from '@mintage/core/light'

import type { Combo } from './state.ts'

export type ComboUser = { profile: string; shots: string[] | null }

/**
 * 위 막대가 고를 수 있는 프로필·장. 그 템플릿을 쓰는 곳(core templateUsers)만 고르고,
 * 아무도 쓰지 않으면 미리 볼 수 있게 템플릿 종류의 모든 프로필·장을 낸다.
 */
export function comboUsers(config: ProjectConfig, presets: PresetRegistry, templateId: string): { users: ComboUser[]; used: boolean } {
  const users = templateUsers(config, presets, templateId)
  if (users.length > 0) return { users, used: true }
  const all = Object.keys(config.profiles)
    .sort()
    .filter((name) => presets.get(config.profiles[name]!.preset)?.kind === 'template')
    .map((name) => ({ profile: name, shots: config.profiles[name]!.shots?.map((s) => s.id) ?? null }))
  return { users: all, used: false }
}

/** 그 프로필이 만드는 언어. 언어가 없는 프리셋은 기본 언어 하나다(전개와 같은 규칙). */
export function comboLocales(config: ProjectConfig, presets: PresetRegistry, profile: string): string[] {
  const p = config.profiles[profile]
  const preset = p && presets.get(p.preset)
  if (!p || !preset) return []
  return preset.localized ? (p.locales ?? config.locales) : [config.defaultLocale]
}

export function comboDevices(config: ProjectConfig, presets: PresetRegistry, profile: string): string[] {
  const p = config.profiles[profile]
  const preset = p && presets.get(p.preset)
  if (!p || !preset?.devices) return []
  return p.devices ?? Object.keys(preset.devices)
}

const pick = (options: string[], wanted: string | null | undefined): string | undefined =>
  wanted != null && options.includes(wanted) ? wanted : options[0]

/** 바라는 조합을 고를 수 있는 값으로 맞춘다. 맞지 않는 축은 첫 값으로. 고를 프로필이 없으면 profile 이 ''. */
export function fitCombo(
  config: ProjectConfig,
  presets: PresetRegistry,
  users: ComboUser[],
  wanted: { profile?: string | null; shot?: string | null; locale?: string | null; device?: string | null },
): Combo {
  const user = users.find((u) => u.profile === wanted.profile) ?? users[0]
  if (!user) return { profile: '', locale: config.defaultLocale }
  const combo: Combo = {
    profile: user.profile,
    locale: pick(comboLocales(config, presets, user.profile), wanted.locale) ?? config.defaultLocale,
  }
  const shot = user.shots ? pick(user.shots, wanted.shot) : undefined
  if (shot !== undefined) combo.shot = shot
  const device = pick(comboDevices(config, presets, user.profile), wanted.device)
  if (device !== undefined) combo.device = device
  return combo
}

/** 조합의 문구 값. 장이 덮은 값이 이긴다. 언어별 값은 고른 언어만, 없으면 빠진다(빈 글자로 그린다). */
export function comboVars(config: ProjectConfig, combo: Combo): Record<string, string> {
  const profile = config.profiles[combo.profile]
  if (!profile) return {}
  const shot = profile.shots?.find((s) => s.id === combo.shot)
  const vars: Record<string, string> = {}
  for (const [name, value] of Object.entries({ ...profile.vars, ...shot?.vars })) {
    const picked = typeof value === 'string' ? value : value[combo.locale]
    if (picked !== undefined) vars[name] = picked
  }
  return vars
}

/** 조합의 원본 매핑(자리 → 원본 이름). 장의 매핑이 프로필의 것을 덮는다(전개와 같은 규칙). */
export function comboSources(config: ProjectConfig, combo: Combo): Record<string, string> {
  const profile = config.profiles[combo.profile]
  if (!profile) return {}
  const shot = profile.shots?.find((s) => s.id === combo.shot)
  return { ...profile.sources, ...shot?.sources }
}
