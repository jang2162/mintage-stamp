import { canonicalJson, fingerprint, RENDERER_VERSION, sha256Hex } from './hash.ts'
import { isLocalizedMap } from './locale.ts'
import type { Localized } from './locale.ts'
import { CUSTOM_PRESET_PREFIX } from './presets/custom.ts'
import type { DeviceSpec, OutputSpec, Preset, PresetRegistry } from './presets/types.ts'
import { outputKeyId } from './output-key.ts'
import type { OutputKey } from './output-key.ts'
import type { ProjectConfig, ShotDecl } from './project-config.ts'
import { templateSlots, templateVars } from './template/schema.ts'
import type { TemplateDoc } from './template/schema.ts'

/** 원본 자리 → ('*' 또는 언어) → 원본 해시. 서버가 저장된 원본으로 만든다. */
export { outputKeyId }
export type { OutputKey }

export type SourceIndex = Record<string, Record<string, string>>

export type ExpandedOutput = {
  key: OutputKey
  /** 그릴 때 쓰는 언어. 언어 축이 있으면 key.locale, 없으면 프로젝트의 기본 언어. */
  locale: string
  preset: Preset
  output: OutputSpec
  device?: DeviceSpec
  templateId: string | null
  /** 템플릿 자리 이름 → 해석이 끝난 원본 해시 */
  images: Record<string, string>
  vars: Record<string, string>
  background?: string
  /** 파일이 여럿인 묶음(파비콘·로고)이면 true. 받는 쪽은 디렉터리 경로에만 둔다. */
  bundle: boolean
  /** 경로의 {locale} 에 넣을 값. key.locale 에 프리셋 localeMap 을 적용한 것이고, 언어 축이 없으면 null. */
  localeDir: string | null
  /** 템플릿 출력의 형식. 묶음은 파일마다 형식이 달라 null. */
  format: 'png' | 'jpeg' | null
  /** error 가 있으면 빈 문자열 */
  fingerprint: string
  notes: string[]
  error?: string
}

export type ExpandContext = { presets: PresetRegistry; templates: Record<string, TemplateDoc>; fontHashes: string[] }

type Combo = { locale: string | null; device: string | null; shot: ShotDecl | null }

function axes(locales: (string | null)[], devices: (string | null)[], shots: (ShotDecl | null)[]): Combo[] {
  const combos: Combo[] = []
  for (const locale of locales) for (const device of devices) for (const shot of shots) combos.push({ locale, device, shot })
  return combos
}

// 템플릿이 아닌 종류는 생성기가 고정된 자리를 읽는다. logo-dark 는 있으면 쓰는 자리다.
function requiredSlots(preset: Preset, template: TemplateDoc | undefined): { slot: string; optional?: boolean }[] {
  if (preset.kind === 'favicon') return [{ slot: 'icon' }]
  if (preset.kind === 'resize') return [{ slot: 'logo' }, { slot: 'logo-dark', optional: true }]
  return template ? templateSlots(template).map((slot) => ({ slot })) : []
}

export function expandProfile(name: string, project: ProjectConfig, sources: SourceIndex, ctx: ExpandContext): ExpandedOutput[] {
  const profile = project.profiles[name]
  if (!profile) throw new Error(`알 수 없는 프로필입니다: ${name}`)
  const preset = ctx.presets.get(profile.preset)
  if (!preset) throw new Error(`알 수 없는 프리셋입니다: ${profile.preset}`)

  const locales = preset.localized ? (profile.locales ?? project.locales) : [null]
  const devices = profile.devices ?? (preset.devices ? Object.keys(preset.devices) : [null])
  const shots = profile.shots ?? [null]
  // 템플릿 종류만 출력 항목마다 늘어난다. 묶음 종류는 조합마다 하나이고 outputs[0] 이 기준 크기다.
  // custom 은 프리셋에 출력이 없고 프로필의 size·format 으로 하나를 만든다(size 는 parseProjectConfig 가 강제한다).
  const outputs: OutputSpec[] =
    preset.id === 'custom' && profile.size
      ? [
          {
            name: 'custom',
            width: profile.size[0],
            height: profile.size[1],
            format: profile.format ?? 'png',
            alpha: profile.format !== 'jpeg',
          },
        ]
      : preset.kind === 'template'
        ? preset.outputs
        : preset.outputs.slice(0, 1)

  const templateId = preset.kind === 'template' ? (profile.template ?? preset.defaultTemplate ?? null) : null
  const template = templateId !== null ? ctx.templates[templateId] : undefined
  const templateHash = template ? sha256Hex(canonicalJson(template)) : null

  const bundle = preset.kind !== 'template'
  const results: ExpandedOutput[] = []
  for (const c of axes(locales, devices, shots)) {
    // 언어 축이 없는 프리셋은 기본 언어로 변수와 원본을 해석한다.
    const lang = c.locale ?? project.defaultLocale
    const errors: string[] = []
    const notes: string[] = []

    let device: DeviceSpec | undefined
    if (c.device !== null) {
      device = preset.devices?.[c.device]
      if (!device) errors.push(`프리셋 ${preset.id} 에 없는 기기입니다: ${c.device}`)
    }
    if (preset.kind === 'template' && templateId === null) errors.push(`프리셋 ${preset.id} 에 템플릿이 없습니다`)
    else if (templateId !== null && !template) errors.push(`알 수 없는 템플릿입니다: ${templateId}`)

    const vars: Record<string, string> = {}
    const declared: Record<string, Localized<string>> = { ...profile.vars, ...c.shot?.vars }
    for (const [k, v] of Object.entries(declared)) {
      if (isLocalizedMap(v)) {
        const value = v[lang]
        if (typeof value === 'string') vars[k] = value
        else errors.push(`변수 ${k} 에 ${lang} 값이 없습니다`)
      } else {
        vars[k] = v as string
      }
    }

    // 선언됐지만 언어 값이 없는 변수는 위에서 이미 적었으므로 아예 선언되지 않은 것만 모은다.
    const missingVars = template ? templateVars(template).filter((v) => vars[v] === undefined && !Object.hasOwn(declared, v)) : []
    if (missingVars.length > 0) errors.push(`변수 없음: ${missingVars.join(', ')}`)

    const images: Record<string, string> = {}
    const usedSources: Record<string, string> = {}
    const mapping: Record<string, string> = { ...profile.sources, ...c.shot?.sources }
    for (const { slot, optional } of requiredSlots(preset, template)) {
      const ref = mapping[slot] ?? slot
      const entry = sources[ref]
      // 공통 판만 있는 자리는 공통 판이 정상 경로다. 언어별 판이 있는 자리에서 공통 판으로 내려갈 때만 대체로 적는다.
      const localizedSlot = entry !== undefined && Object.keys(entry).some((k) => k !== '*')
      const order: [string, string][] = [
        [lang, ''],
        ['*', localizedSlot ? `${ref}: ${lang} 없음 → 공통 판 사용` : ''],
        [project.defaultLocale, `${ref}: ${lang} 없음 → ${project.defaultLocale} 판 사용`],
      ]
      const hit = entry ? order.find(([l]) => Object.hasOwn(entry, l)) : undefined
      if (!hit) {
        if (optional) notes.push(`${ref} 없음`)
        else errors.push(`원본 ${ref} 이 없습니다 (자리 ${slot}, 언어 ${lang})`)
        continue
      }
      const [used, note] = hit
      images[slot] = entry![used]
      usedSources[`${slot}@${used}`] = entry![used]
      if (note) notes.push(note)
    }

    for (const base of outputs) {
      // 프리셋 객체는 공유되므로 복사한 뒤 기기 크기를 덮어쓴다.
      const output: OutputSpec = device ? { ...base, width: device.width, height: device.height } : { ...base }
      const key: OutputKey = { profile: name, shot: c.shot?.id ?? null, device: c.device, locale: c.locale }
      const result: ExpandedOutput = {
        key,
        locale: lang,
        preset,
        output,
        templateId,
        images: { ...images },
        vars: { ...vars },
        bundle,
        localeDir: c.locale === null ? null : (preset.localeMap?.[c.locale] ?? c.locale),
        format: bundle ? null : output.format,
        fingerprint: '',
        notes: [...notes],
      }
      if (device) result.device = { ...device, frame: { ...device.frame } }
      if (profile.background !== undefined) result.background = profile.background
      if (errors.length > 0) {
        result.error = errors.join('; ')
      } else {
        result.fingerprint = fingerprint({
          sources: usedSources,
          template: templateHash,
          // 사용자 프리셋의 판은 제목만 고쳐도 오른다. 결과를 바꾸는 값(크기·형식·알파·기기)은 settings 에 이미 있으므로 판은 넣지 않는다.
          preset: { id: preset.id, version: preset.id.startsWith(CUSTOM_PRESET_PREFIX) ? 0 : preset.version },
          // 받을 경로는 레포마다 다르므로 넣지 않는다. 같은 설정이면 어느 레포가 받든 같은 지문이다.
          settings: { output, device, vars, background: profile.background, key, locale: lang },
          renderer: RENDERER_VERSION,
          fonts: ctx.fontHashes,
        })
      }
      results.push(result)
    }
  }
  return results
}

export function expandProject(project: ProjectConfig, sources: SourceIndex, ctx: ExpandContext): ExpandedOutput[] {
  return Object.keys(project.profiles).flatMap((name) => expandProfile(name, project, sources, ctx))
}
