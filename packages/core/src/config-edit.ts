import type { SourceIndex } from './expand.ts'
import { isLocalizedMap } from './locale.ts'
import type { Localized } from './locale.ts'
import type { PresetRegistry } from './presets/types.ts'
import type { ProfileConfig, ProjectConfig, ShotDecl } from './project-config.ts'
import { pickSourceLocale, presetSlots, sourceRef } from './source-slots.ts'
import { templateVars } from './template/schema.ts'
import type { TemplateDoc } from './template/schema.ts'
import { templateFor } from './template/select.ts'

// 편집기가 설정을 고치는 함수들. 웹이 설정의 편집 기록을 들고 있으므로 입력을 고치지 않고 바뀐 경로만 새 객체로 만든다.

function profileOf(config: ProjectConfig, name: string): ProfileConfig {
  const profile = config.profiles[name]
  if (!profile) throw new Error(`알 수 없는 프로필입니다: ${name}`)
  return profile
}

function shotIndex(profile: ProfileConfig, profileName: string, shot: string | undefined): number {
  if (!profile.shots) return -1
  if (shot === undefined) throw new Error(`프로필 ${profileName} 은 장이 있어 장을 골라야 합니다`)
  const i = profile.shots.findIndex((s) => s.id === shot)
  if (i < 0) throw new Error(`프로필 ${profileName} 에 없는 장입니다: ${shot}`)
  return i
}

function withProfile(config: ProjectConfig, name: string, profile: ProfileConfig): ProjectConfig {
  return { ...config, profiles: { ...config.profiles, [name]: profile } }
}

function withShot(profile: ProfileConfig, i: number, shot: ShotDecl): ProfileConfig {
  const shots = [...profile.shots!]
  shots[i] = shot
  return { ...profile, shots }
}

/**
 * 고른 조합의 문구 하나를 고친다.
 * - 장이 없는 프로필은 profile.vars, 장이 있는 프로필은 언제나 그 장의 vars 에 쓴다. 지금 값이 profile.vars 에만 있으면
 *   그 장으로 복사한 뒤 고치므로 다른 장은 공유 값을 그대로 쓴다.
 * - 지금 값이 언어 공통 문자열이면 프로필의 모든 언어(profile.locales ?? 프로젝트 locales)로 펼쳐 원래 값을 넣고 고른 언어만 바꾼다.
 *   전개는 언어 값이 없으면 오류이므로, 펼치지 않으면 다른 언어가 그 순간 비게 된다.
 */
export function setTextValue(
  config: ProjectConfig,
  at: { profile: string; shot?: string; locale: string; var: string; value: string },
): ProjectConfig {
  const profile = profileOf(config, at.profile)
  const i = shotIndex(profile, at.profile, at.shot)
  const shot = i >= 0 ? profile.shots![i]! : undefined
  const current: Localized<string> | undefined = shot?.vars?.[at.var] ?? profile.vars?.[at.var]

  let next: Record<string, string>
  if (current === undefined) next = { [at.locale]: at.value }
  else if (isLocalizedMap(current)) next = { ...(current as Record<string, string>), [at.locale]: at.value }
  else {
    next = Object.fromEntries((profile.locales ?? config.locales).map((l) => [l, current]))
    next[at.locale] = at.value
  }

  if (!shot) return withProfile(config, at.profile, { ...profile, vars: { ...profile.vars, [at.var]: next } })
  return withProfile(config, at.profile, withShot(profile, i, { ...shot, vars: { ...shot.vars, [at.var]: next } }))
}

/**
 * 그 장만 쓰는 원본 이름을 정한다. 장에 그 자리의 매핑이 이미 있으면 그 이름과 설정을 그대로 돌려주고,
 * 없으면 `<slot>-<shotId>` 를 장의 sources 에 더한다(프로필의 매핑은 보지 않는다 — 다른 장의 캡처를 바꾸지 않기 위해서다).
 */
export function setShotSource(
  config: ProjectConfig,
  at: { profile: string; shot: string; slot: string },
): { config: ProjectConfig; sourceName: string } {
  const profile = profileOf(config, at.profile)
  const i = shotIndex(profile, at.profile, at.shot)
  if (i < 0) throw new Error(`프로필 ${at.profile} 에는 장이 없습니다`)
  const shot = profile.shots![i]!
  const existing = shot.sources?.[at.slot]
  if (existing !== undefined) return { config, sourceName: existing }
  const sourceName = `${at.slot}-${shot.id}`
  const next = withProfile(config, at.profile, withShot(profile, i, { ...shot, sources: { ...shot.sources, [at.slot]: sourceName } }))
  return { config: next, sourceName }
}

export type MissingCombo = { profile: string; shot: string | null; locale: string; device: string | null; vars: string[]; slots: string[] }

/**
 * 그 템플릿을 쓰는 조합 중 문구나 원본이 빠져 전개가 실패할 것들. 순서는 설정의 프로필 → 장 → 언어 → 기기.
 * vars 는 변수 이름(템플릿 변수, 그다음 템플릿이 쓰지 않는 선언 변수), slots 는 템플릿 자리 이름이다(원본 이름이 아니다 — 편집기는 자리로 setShotSource 를 부른다).
 * 값·원본을 찾는 규칙은 전개와 같다(언어 값이 없는 문구는 빠진 것, 원본은 그 언어 → 공통 판 → 기본 언어).
 * 템플릿 문서를 모르면 빈 목록이다.
 */
export function missingInputs(
  config: ProjectConfig,
  ctx: { presets: PresetRegistry; templates: Record<string, TemplateDoc>; sources: SourceIndex },
  template: string,
): MissingCombo[] {
  const doc = ctx.templates[template]
  if (!doc) return []
  const needVars = templateVars(doc)
  const result: MissingCombo[] = []
  for (const [name, profile] of Object.entries(config.profiles)) {
    const preset = ctx.presets.get(profile.preset)
    if (!preset) continue
    const locales = preset.localized ? (profile.locales ?? config.locales) : [config.defaultLocale]
    const devices = profile.devices ?? (preset.devices ? Object.keys(preset.devices) : [null])
    for (const shot of profile.shots ?? [undefined]) {
      if (templateFor(profile, shot, preset) !== template) continue
      const declared: Record<string, Localized<string>> = { ...profile.vars, ...shot?.vars }
      const mapping: Record<string, string> = { ...profile.sources, ...shot?.sources }
      const slots = presetSlots(preset, doc).filter((s) => !s.optional)
      for (const locale of locales) {
        // 템플릿이 쓰는 변수에 더해 선언된 모든 변수를 본다 — 전개는 언어 값이 없는 선언 변수가 있으면 템플릿이 쓰지 않아도 실패한다.
        const names = [...needVars, ...Object.keys(declared).filter((v) => !needVars.includes(v))]
        const vars = names.filter((v) => {
          const value = declared[v]
          return value === undefined || (isLocalizedMap(value) && typeof value[locale] !== 'string')
        })
        const missingSlots = slots
          .filter(({ slot }) => pickSourceLocale(ctx.sources[sourceRef(slot, mapping)], locale, config.defaultLocale) === undefined)
          .map((s) => s.slot)
        if (vars.length === 0 && missingSlots.length === 0) continue
        for (const device of devices) {
          result.push({ profile: name, shot: shot?.id ?? null, locale, device, vars, slots: missingSlots })
        }
      }
    }
  }
  return result
}

/**
 * 템플릿 id(builtin/<name>·project/<name>)를 쓰는 곳, 프로필 이름순. 장이 없는 프로필은 shots 가 null,
 * 장이 있으면 그 템플릿을 쓰는 장 id(설정 순서)이고 하나도 없으면 그 프로필은 빠진다. 모르는 프리셋의 프로필은 고를 수 없어 뺀다.
 */
export function templateUsers(config: ProjectConfig, presets: PresetRegistry, name: string): { profile: string; shots: string[] | null }[] {
  const users: { profile: string; shots: string[] | null }[] = []
  for (const profileName of Object.keys(config.profiles).sort()) {
    const profile = config.profiles[profileName]!
    const preset = presets.get(profile.preset)
    if (!preset) continue
    if (!profile.shots) {
      if (templateFor(profile, undefined, preset) === name) users.push({ profile: profileName, shots: null })
      continue
    }
    const shots = profile.shots.filter((s) => templateFor(profile, s, preset) === name).map((s) => s.id)
    if (shots.length > 0) users.push({ profile: profileName, shots })
  }
  return users
}

/**
 * 설정에 글자 그대로 적힌 템플릿 참조(프로필·장의 template)로 그 템플릿을 쓰는 곳을 모은다. 프리셋 종류는 보지 않는다 —
 * 설정 검증(crossCheck)이 프리셋과 무관하게 모든 project/<name> 참조가 있는지 보므로, 지워도 되는지는 이 목록으로 판단한다.
 * 장이 있는 프로필의 shots 는 그 템플릿을 쓰는 장(장의 template, 없으면 프로필의 것)이고, 프로필의 template 만 가리키고
 * 쓰는 장이 없으면 null 이다.
 */
export function templateReferences(config: ProjectConfig, name: string): { profile: string; shots: string[] | null }[] {
  const users: { profile: string; shots: string[] | null }[] = []
  for (const profileName of Object.keys(config.profiles).sort()) {
    const profile = config.profiles[profileName]!
    const shots = (profile.shots ?? []).filter((s) => (s.template ?? profile.template) === name).map((s) => s.id)
    if (shots.length > 0) users.push({ profile: profileName, shots })
    else if (profile.template === name) users.push({ profile: profileName, shots: null })
  }
  return users
}
