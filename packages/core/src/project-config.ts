import { z } from 'zod'
import { LOCALE_PATTERN } from './locale.ts'
import type { Localized } from './locale.ts'
import type { PresetRegistry } from './presets/types.ts'
import { COLOR_RULE, isCssColor } from './template/color.ts'

export type ShotDecl = {
  id: string
  /** 이 장만 다른 템플릿을 쓸 때. 없으면 프로필의 template → 프리셋 기본. */
  template?: string
  sources?: Record<string, string>
  vars?: Record<string, Localized<string>>
}

export type ProfileConfig = {
  preset: string
  template?: string
  locales?: string[]
  devices?: string[]
  sources?: Record<string, string>
  vars?: Record<string, Localized<string>>
  shots?: ShotDecl[]
  background?: string
  /** custom 프리셋만 쓴다. [너비, 높이] */
  size?: [number, number]
  format?: 'png' | 'jpeg'
}

/** 서버가 판 관리하는 프로젝트 설정. 프로젝트 ID 와 레포 몫(주소·원본 파일·받을 경로)은 여기에 없다. */
export type ProjectConfig = {
  locales: string[]
  defaultLocale: string
  profiles: Record<string, ProfileConfig>
}

export type ConfigIssue = { path: string; message: string }

/** 프로젝트 설정과 레포 mintage.json 이 함께 쓰는 검증 실패. issues 는 서버 응답(422)에 그대로 실린다. */
export class ConfigError extends Error {
  readonly issues: ConfigIssue[]
  constructor(issues: ConfigIssue[], what = '설정') {
    super(`${what}이 올바르지 않습니다:\n${issues.map((i) => `- ${i.path}: ${i.message}`).join('\n')}`)
    this.name = 'ConfigError'
    this.issues = issues
  }
}

/** 프로젝트 slug 규칙. 서버의 URL 경로도 같은 규칙을 쓴다. */
export const PROJECT_PATTERN = /^[a-z0-9][a-z0-9-]{0,62}$/

/**
 * 원본 자리 이름과 프로젝트 템플릿 이름(project/<name> 의 name) 규칙.
 * 서버 URL 경로 한 칸으로 올라가므로 서버 라우트도 같은 상수를 쓴다.
 */
export const SLOT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/

export const SLOT_RULE = '영문이나 숫자로 시작하고, 영문, 숫자, 마침표(.), 밑줄(_), 하이픈(-)만 128자까지 쓸 수 있습니다'

/** custom 프리셋 size 의 한 변 최대값. */
export const MAX_CUSTOM_SIDE = 8192

const locale = z.string().regex(LOCALE_PATTERN, '언어 코드가 올바르지 않습니다. 예: ko, en, zh-Hant')
export const localizedString = z.union([z.string(), z.record(locale, z.string())])
const vars = z.record(z.string(), localizedString)
const slots = z.record(z.string(), z.string())

const shotSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9-]+$/, '영문 소문자, 숫자, 하이픈(-)만 쓸 수 있습니다'),
  template: z.string().optional(),
  sources: slots.optional(),
  vars: vars.optional(),
})

const profileSchema = z.strictObject({
  preset: z.string(),
  template: z.string().optional(),
  locales: z.array(locale).min(1).optional(),
  devices: z.array(z.string()).min(1).optional(),
  sources: slots.optional(),
  vars: vars.optional(),
  shots: z.array(shotSchema).min(1).optional(),
  background: z.string().refine(isCssColor, COLOR_RULE).optional(),
  // 범위(1–8192)는 crossCheck 가 본다 — 오류 경로를 한 변이 아니라 size 로 모은다.
  size: z.tuple([z.number().int(), z.number().int()]).optional(),
  format: z.enum(['png', 'jpeg']).optional(),
})

const projectConfigSchema = z.strictObject({
  locales: z.array(locale).min(1).default(['en']),
  defaultLocale: locale.optional(),
  profiles: z.record(z.string(), profileSchema),
})

const dot = (path: PropertyKey[]) => path.map(String).join('.')

/** zod 의 실패를 ConfigIssue 로 옮긴다. 모르는 키는 키 이름이 보이게 다시 쓴다. */
export function zodIssues(error: z.ZodError): ConfigIssue[] {
  return error.issues.map((i) => ({
    path: dot(i.path),
    message: i.code === 'unrecognized_keys' ? `알 수 없는 키입니다: ${i.keys.join(', ')}` : i.message,
  }))
}

function crossCheck(c: ProjectConfig, presets: PresetRegistry, templateNames: ReadonlySet<string>): ConfigIssue[] {
  const issues: ConfigIssue[] = []
  const add = (path: string, message: string) => issues.push({ path, message })

  if (!c.locales.includes(c.defaultLocale)) {
    add('defaultLocale', `locales에 없는 언어입니다: ${c.defaultLocale}`)
  }

  for (const [name, p] of Object.entries(c.profiles)) {
    const base = `profiles.${name}`
    // 레포 outputs 키와 같은 규칙이어야 레포가 받을 수 있다. / 가 들어가면 outputKeyId 도 깨진다.
    if (!SLOT_PATTERN.test(name)) add(base, `프로필 이름이 올바르지 않습니다(${SLOT_RULE}): ${name}`)
    // 장의 template 도 프로필의 것과 같은 규칙이다.
    const checkTemplate = (path: string, template: string | undefined) => {
      if (!template?.startsWith('project/')) return
      const tname = template.slice('project/'.length)
      if (!SLOT_PATTERN.test(tname)) add(path, `프로젝트 템플릿 이름이 올바르지 않습니다(${SLOT_RULE}): ${template}`)
      else if (!templateNames.has(tname)) add(path, `서버에 없는 프로젝트 템플릿입니다: ${template}`)
    }
    checkTemplate(`${base}.template`, p.template)
    p.shots?.forEach((s, i) => checkTemplate(`${base}.shots.${i}.template`, s.template))
    const preset = presets.get(p.preset)
    if (!preset) {
      add(`${base}.preset`, `알 수 없는 프리셋입니다: ${p.preset}`)
    } else {
      // custom 은 크기를 프로필에서 받는다. 그 밖에 출력이 없는 프리셋은 산출물 0개로 조용히 지나가지 않게 막는다.
      if (preset.id === 'custom') {
        if (!p.size) add(`${base}.size`, `custom 프리셋에는 size([너비, 높이])가 필요합니다`)
        else if (p.size.some((n) => n < 1 || n > MAX_CUSTOM_SIDE)) {
          add(`${base}.size`, `너비와 높이는 1–${MAX_CUSTOM_SIDE} 사이여야 합니다 (현재 ${p.size.join('×')})`)
        }
      } else if (preset.outputs.length === 0) {
        add(`${base}.preset`, `아직 지원하지 않는 프리셋입니다: ${preset.id}`)
      }
      const seenDevices = new Set<string>()
      p.devices?.forEach((d, i) => {
        if (!preset.devices || !Object.hasOwn(preset.devices, d)) {
          add(`${base}.devices.${i}`, `${p.preset} 프리셋에 없는 기기입니다: ${d}`)
        } else if (seenDevices.has(d)) {
          add(`${base}.devices.${i}`, `기기가 겹칩니다: ${d}`)
        }
        seenDevices.add(d)
      })
      const { minCount, maxCount } = preset.constraints ?? {}
      const shots = p.shots?.length
      if (shots !== undefined && maxCount !== undefined && shots > maxCount) {
        add(`${base}.shots`, `${preset.id} 프리셋은 최대 ${maxCount}장입니다 (현재 ${shots}장)`)
      }
      if (shots !== undefined && minCount !== undefined && shots < minCount) {
        add(`${base}.shots`, `${preset.id} 프리셋은 최소 ${minCount}장입니다 (현재 ${shots}장)`)
      }
    }

    p.locales?.forEach((l, i) => {
      if (!c.locales.includes(l)) add(`${base}.locales.${i}`, `프로젝트 locales에 없는 언어입니다: ${l}`)
    })

    // 원본 자리는 따로 선언하지 않는다. 올라온 적 없는 자리는 전개가 그 산출물의 오류로 알린다.
    const checkSlots = (path: string, s: Record<string, string> | undefined) => {
      for (const [slot, ref] of Object.entries(s ?? {})) {
        if (!SLOT_PATTERN.test(ref)) add(`${path}.${slot}`, `원본 이름이 올바르지 않습니다(${SLOT_RULE}): ${ref}`)
      }
    }
    checkSlots(`${base}.sources`, p.sources)
    p.shots?.forEach((s, i) => checkSlots(`${base}.shots.${i}.sources`, s.sources))

    const seen = new Set<string>()
    p.shots?.forEach((s, i) => {
      if (seen.has(s.id)) add(`${base}.shots.${i}.id`, `장 ID가 겹칩니다: ${s.id}`)
      seen.add(s.id)
    })
  }
  return issues
}

/** templateNames 는 그 프로젝트에 저장된 템플릿 이름들이다. project/<name> 참조는 이 안에 있어야 한다. */
export function parseProjectConfig(json: unknown, presets: PresetRegistry, opts: { templateNames: string[] }): ProjectConfig {
  const parsed = projectConfigSchema.safeParse(json)
  if (!parsed.success) throw new ConfigError(zodIssues(parsed.error), '프로젝트 설정')
  const d = parsed.data
  const c: ProjectConfig = { ...d, defaultLocale: d.defaultLocale ?? d.locales[0]! }
  const issues = crossCheck(c, presets, new Set(opts.templateNames))
  if (issues.length > 0) throw new ConfigError(issues, '프로젝트 설정')
  return c
}
