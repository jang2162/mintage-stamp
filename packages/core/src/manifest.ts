import { z } from 'zod'
import { LOCALE_PATTERN } from './locale.ts'
import type { Localized } from './locale.ts'

export type ShotDecl = {
  id: string
  sources?: Record<string, string>
  vars?: Record<string, Localized<string>>
}

export type ProfileDecl = {
  preset: string
  template?: string
  locales?: string[]
  devices?: string[]
  sources?: Record<string, string>
  vars?: Record<string, Localized<string>>
  shots?: ShotDecl[]
  out: string
  background?: string
}

export type Manifest = {
  server: string
  project: string
  capture?: string
  locales: string[]
  defaultLocale: string
  sources: Record<string, Localized<string>>
  profiles: Record<string, ProfileDecl>
}

// Task 4 의 Preset 이 이 모양을 만족한다.
export type PresetLike = { localized: boolean; devices?: Record<string, unknown> }
export type PresetRegistry = { get(id: string): PresetLike | undefined }

export type ManifestIssue = { path: string; message: string }

export class ManifestError extends Error {
  readonly issues: ManifestIssue[]
  constructor(issues: ManifestIssue[]) {
    super(`mintage.json 이 올바르지 않습니다:\n${issues.map((i) => `- ${i.path}: ${i.message}`).join('\n')}`)
    this.name = 'ManifestError'
    this.issues = issues
  }
}

const locale = z.string().regex(LOCALE_PATTERN, 'BCP 47 언어 코드가 아닙니다')
const localizedString = z.union([z.string(), z.record(locale, z.string())])
const vars = z.record(z.string(), localizedString)
const slots = z.record(z.string(), z.string())

const shotSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/, '소문자·숫자·하이픈만 쓸 수 있습니다'),
  sources: slots.optional(),
  vars: vars.optional(),
})

const profileSchema = z.object({
  preset: z.string(),
  template: z.string().optional(),
  locales: z.array(locale).optional(),
  devices: z.array(z.string()).optional(),
  sources: slots.optional(),
  vars: vars.optional(),
  shots: z.array(shotSchema).optional(),
  out: z.string(),
  background: z.string().optional(),
})

const manifestSchema = z.object({
  server: z.string(),
  project: z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/, '소문자·숫자·하이픈, 63자 이하'),
  capture: z.string().optional(),
  locales: z.array(locale).min(1).default(['en']),
  defaultLocale: locale.optional(),
  sources: z.record(z.string(), localizedString),
  profiles: z.record(z.string(), profileSchema),
})

const dot = (path: PropertyKey[]) => path.map(String).join('.')

function crossCheck(m: Manifest, presets: PresetRegistry): ManifestIssue[] {
  const issues: ManifestIssue[] = []
  const add = (path: string, message: string) => issues.push({ path, message })

  if (!m.locales.includes(m.defaultLocale)) {
    add('defaultLocale', `locales 에 없는 언어입니다: ${m.defaultLocale}`)
  }

  for (const [name, p] of Object.entries(m.profiles)) {
    const base = `profiles.${name}`
    const preset = presets.get(p.preset)
    if (!preset) {
      add(`${base}.preset`, `알 수 없는 프리셋입니다: ${p.preset}`)
    } else {
      p.devices?.forEach((d, i) => {
        if (!preset.devices || !Object.hasOwn(preset.devices, d)) {
          add(`${base}.devices.${i}`, `프리셋 ${p.preset} 에 없는 기기입니다: ${d}`)
        }
      })
    }

    p.locales?.forEach((l, i) => {
      if (!m.locales.includes(l)) add(`${base}.locales.${i}`, `매니페스트 locales 에 없는 언어입니다: ${l}`)
    })

    const checkSlots = (path: string, s: Record<string, string> | undefined) => {
      for (const [slot, ref] of Object.entries(s ?? {})) {
        if (!Object.hasOwn(m.sources, ref)) add(`${path}.${slot}`, `sources 에 없는 원본입니다: ${ref}`)
      }
    }
    checkSlots(`${base}.sources`, p.sources)
    p.shots?.forEach((s, i) => checkSlots(`${base}.shots.${i}.sources`, s.sources))

    const seen = new Set<string>()
    p.shots?.forEach((s, i) => {
      if (seen.has(s.id)) add(`${base}.shots.${i}.id`, `장 id 가 겹칩니다: ${s.id}`)
      seen.add(s.id)
    })

    const axes: [string, number][] = [
      ['{locale}', preset?.localized ? (p.locales ?? m.locales).length : 1],
      ['{device}', p.devices?.length ?? 1],
      ['{shot}', p.shots?.length ?? 1],
    ]
    for (const [token, count] of axes) {
      if (count >= 2 && !p.out.includes(token)) {
        add(`${base}.out`, `값이 ${count}개인 축이 있어 out 에 ${token} 이 있어야 합니다`)
      }
    }
  }
  return issues
}

export function parseManifest(json: unknown, presets: PresetRegistry): Manifest {
  const parsed = manifestSchema.safeParse(json)
  if (!parsed.success) {
    throw new ManifestError(parsed.error.issues.map((i) => ({ path: dot(i.path), message: i.message })))
  }
  const d = parsed.data
  const m: Manifest = { ...d, defaultLocale: d.defaultLocale ?? d.locales[0] }
  const issues = crossCheck(m, presets)
  if (issues.length > 0) throw new ManifestError(issues)
  return m
}
