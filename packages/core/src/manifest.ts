import { z } from 'zod'
import { LOCALE_PATTERN } from './locale.ts'
import type { Localized } from './locale.ts'
import type { PresetRegistry } from './presets/types.ts'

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
  /** custom 프리셋만 쓴다. [너비, 높이] */
  size?: [number, number]
  format?: 'png' | 'jpeg'
}

export type Manifest = {
  server: string
  project: string
  capture?: string
  /** 프로젝트 템플릿 이름 → mintage.json 기준 상대 경로. 서버는 저장만 한다. */
  templates?: Record<string, string>
  locales: string[]
  defaultLocale: string
  sources: Record<string, Localized<string>>
  profiles: Record<string, ProfileDecl>
}

export type ManifestIssue = { path: string; message: string }

export class ManifestError extends Error {
  readonly issues: ManifestIssue[]
  constructor(issues: ManifestIssue[]) {
    super(`mintage.json 이 올바르지 않습니다:\n${issues.map((i) => `- ${i.path}: ${i.message}`).join('\n')}`)
    this.name = 'ManifestError'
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

const SLOT_RULE = '영문·숫자로 시작하고 영문·숫자·. _ - 만, 128자 이하여야 합니다'

/** custom 프리셋 size 의 한 변 최대값. */
export const MAX_CUSTOM_SIDE = 8192

const locale = z.string().regex(LOCALE_PATTERN, 'BCP 47 언어 코드가 아닙니다')
const localizedString = z.union([z.string(), z.record(locale, z.string())])
const vars = z.record(z.string(), localizedString)
const slots = z.record(z.string(), z.string())

const shotSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9-]+$/, '소문자·숫자·하이픈만 쓸 수 있습니다'),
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
  out: z.string(),
  background: z.string().optional(),
  // 범위(1–8192)는 crossCheck 가 본다 — 오류 경로를 한 변이 아니라 size 로 모은다.
  size: z.tuple([z.number().int(), z.number().int()]).optional(),
  format: z.enum(['png', 'jpeg']).optional(),
})

const manifestSchema = z.strictObject({
  $schema: z.string().optional(),
  server: z.string(),
  project: z.string().regex(PROJECT_PATTERN, '소문자·숫자·하이픈, 63자 이하'),
  capture: z.string().optional(),
  templates: z.record(z.string(), z.string()).optional(),
  locales: z.array(locale).min(1).default(['en']),
  defaultLocale: locale.optional(),
  sources: z.record(z.string(), localizedString),
  profiles: z.record(z.string(), profileSchema),
})

const dot = (path: PropertyKey[]) => path.map(String).join('.')

/**
 * out 은 CLI 가 그 경로에 파일을 쓰고 지우는 레포 기준 경로다. 레포 밖을 가리킬 수 있는 꼴이면 이유를, 아니면 undefined.
 * 운영체제마다 달리 읽히는 꼴(\ 구분자, 드라이브 문자)도 막는다.
 */
function repoPathProblem(out: string): string | undefined {
  if (out.startsWith('/')) return '절대 경로'
  if (/^[A-Za-z]:/.test(out)) return '드라이브 문자'
  if (out.includes('\\')) return '\\ 구분자'
  if (out.split('/').includes('..')) return '.. 세그먼트'
  return undefined
}

function crossCheck(m: Manifest, presets: PresetRegistry): ManifestIssue[] {
  const issues: ManifestIssue[] = []
  const add = (path: string, message: string) => issues.push({ path, message })

  if (!m.locales.includes(m.defaultLocale)) {
    add('defaultLocale', `locales 에 없는 언어입니다: ${m.defaultLocale}`)
  }

  for (const key of Object.keys(m.sources)) {
    if (!SLOT_PATTERN.test(key)) add(`sources.${key}`, `원본 이름이 올바르지 않습니다(${SLOT_RULE}): ${key}`)
  }

  for (const [name, path] of Object.entries(m.templates ?? {})) {
    if (!SLOT_PATTERN.test(name)) add(`templates.${name}`, `템플릿 이름이 올바르지 않습니다(${SLOT_RULE}): ${name}`)
    const problem = repoPathProblem(path)
    if (problem) add(`templates.${name}`, `템플릿 경로는 mintage.json 기준 상대 경로여야 합니다(${problem}): ${path}`)
  }

  for (const [name, p] of Object.entries(m.profiles)) {
    const base = `profiles.${name}`
    const outProblem = repoPathProblem(p.out)
    if (outProblem) add(`${base}.out`, `out 은 레포 안의 상대 경로여야 합니다(${outProblem}): ${p.out}`)
    if (p.template?.startsWith('project/') && !SLOT_PATTERN.test(p.template.slice('project/'.length))) {
      add(`${base}.template`, `프로젝트 템플릿 이름이 올바르지 않습니다(${SLOT_RULE}): ${p.template}`)
    } else if (p.template?.startsWith('project/') && !Object.hasOwn(m.templates ?? {}, p.template.slice('project/'.length))) {
      add(`${base}.template`, `templates 에 선언되지 않은 프로젝트 템플릿입니다: ${p.template}`)
    }
    const preset = presets.get(p.preset)
    if (!preset) {
      add(`${base}.preset`, `알 수 없는 프리셋입니다: ${p.preset}`)
    } else {
      // custom 은 크기를 프로필에서 받는다. 그 밖에 출력이 없는 프리셋은 산출물 0개로 조용히 지나가지 않게 막는다.
      if (preset.id === 'custom') {
        if (!p.size) add(`${base}.size`, `프리셋 custom 은 size([너비, 높이])가 필요합니다`)
        else if (p.size.some((n) => n < 1 || n > MAX_CUSTOM_SIDE)) {
          add(`${base}.size`, `size 는 각 변이 1–${MAX_CUSTOM_SIDE} 이어야 합니다 (지금 ${p.size.join('×')})`)
        }
      } else if (preset.outputs.length === 0) {
        add(`${base}.preset`, `아직 지원하지 않는 프리셋입니다: ${preset.id}`)
      }
      // 묶음은 생성기가 정한 이름들을 out 아래에 쓰므로 out 이 디렉터리여야 한다.
      if (preset.kind !== 'template' && !p.out.endsWith('/')) {
        add(`${base}.out`, `프리셋 ${preset.id} 는 여러 파일을 만들므로 out 이 / 로 끝나야 합니다`)
      }
      const seenDevices = new Set<string>()
      p.devices?.forEach((d, i) => {
        if (!preset.devices || !Object.hasOwn(preset.devices, d)) {
          add(`${base}.devices.${i}`, `프리셋 ${p.preset} 에 없는 기기입니다: ${d}`)
        } else if (seenDevices.has(d)) {
          add(`${base}.devices.${i}`, `기기가 겹칩니다: ${d}`)
        }
        seenDevices.add(d)
      })
      const { minCount, maxCount } = preset.constraints ?? {}
      const shots = p.shots?.length
      if (shots !== undefined && maxCount !== undefined && shots > maxCount) {
        add(`${base}.shots`, `프리셋 ${preset.id} 는 최대 ${maxCount}장입니다 (지금 ${shots}장)`)
      }
      if (shots !== undefined && minCount !== undefined && shots < minCount) {
        add(`${base}.shots`, `프리셋 ${preset.id} 는 최소 ${minCount}장입니다 (지금 ${shots}장)`)
      }
    }

    p.locales?.forEach((l, i) => {
      if (!m.locales.includes(l)) add(`${base}.locales.${i}`, `매니페스트 locales 에 없는 언어입니다: ${l}`)
    })

    const checkSlots = (path: string, s: Record<string, string> | undefined) => {
      for (const [slot, ref] of Object.entries(s ?? {})) {
        if (!SLOT_PATTERN.test(ref)) add(`${path}.${slot}`, `원본 이름이 올바르지 않습니다(${SLOT_RULE}): ${ref}`)
        else if (!Object.hasOwn(m.sources, ref)) add(`${path}.${slot}`, `sources 에 없는 원본입니다: ${ref}`)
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
      // devices 를 생략하면 전개가 프리셋의 기기를 전부 쓰므로 그 수로 센다.
      ['{device}', p.devices?.length ?? (preset?.devices ? Object.keys(preset.devices).length : 1)],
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
    throw new ManifestError(
      parsed.error.issues.map((i) => ({
        path: dot(i.path),
        message: i.code === 'unrecognized_keys' ? `알 수 없는 키입니다: ${i.keys.join(', ')}` : i.message,
      })),
    )
  }
  const d = parsed.data
  const { $schema: _schema, ...rest } = d
  const m: Manifest = { ...rest, defaultLocale: d.defaultLocale ?? d.locales[0] }
  const issues = crossCheck(m, presets)
  if (issues.length > 0) throw new ManifestError(issues)
  return m
}
