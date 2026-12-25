import { ConfigError, expandProfile, parseProjectConfig, templateFor, templateRenderInput } from '@mintage/core'
import type { ExpandedOutput, FontSet, GenerateContext, RenderInput, RenderOverrides, TemplateDoc } from '@mintage/core'
import type { Org } from './auth.ts'
import { loadFontSet, loadProjectTemplates, sourceIndex, templateNames } from './reconcile.ts'
import * as assets from './repo/assets.ts'
import * as configs from './repo/configs.ts'
import * as fontsRepo from './repo/fonts.ts'
import { presetRegistry } from './repo/presets.ts'

const fontCache = new Map<string, { key: string; set: Promise<FontSet> }>()

/** 조직이 올린 폰트 목록이 같으면 이전 FontSet 을 다시 쓴다(작업 큐와 미리보기가 함께 쓴다). 실패한 적재는 남기지 않는다. */
export async function cachedFontSet({ orgId, run, blobs }: Org): Promise<FontSet> {
  const uploaded = await run(fontsRepo.list)
  const key = JSON.stringify(uploaded)
  const cached = fontCache.get(orgId)
  if (cached?.key === key) return cached.set
  const set = loadFontSet(uploaded, blobs).then((r) => r.fonts)
  set.catch(() => {
    if (fontCache.get(orgId)?.set === set) fontCache.delete(orgId)
  })
  fontCache.set(orgId, { key, set })
  return set
}

/** 한 프로젝트의 원본·자산 blob 과 폰트로 그리는 문맥. 자산은 그 프로젝트에 올린 것만 읽는다. 트랜잭션 밖에서 부른다. */
export async function generateContext(org: Org, project: string, templates: Record<string, TemplateDoc>): Promise<GenerateContext> {
  return {
    loadBlob: async (hash) => org.blobs.get(hash),
    loadAsset: async (hash) => {
      const row = await org.run((t) => assets.get(t, project, hash))
      if (!row) throw new Error(`이 프로젝트에 없는 파일입니다: ${hash}`)
      return { bytes: org.blobs.get(hash), contentType: row.contentType }
    },
    fonts: await cachedFontSet(org),
    templates,
  }
}

/** 고른 조합을 그릴 수 없다(설정·프로필·축 값이 없거나 템플릿 프리셋이 아님). 라우트가 422 invalid_combo 로 바꾼다. */
export class ComboError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ComboError'
  }
}

export type RenderCombo = { profile: string; shot?: string; locale?: string; device?: string }

/** 자리 → 원본 이름. 저장하지 않은 그 조합의 매핑(편집기가 장의 캡처를 새 이름으로 올린 뒤 등)으로 저장된 매핑을 덮는다. */
export type SourceMapping = Record<string, string>

/**
 * 현재 설정·원본으로 조합 하나를 전개하고 그 출력의 렌더 입력을 만든다. 초안 템플릿(overrides.template)은 그 조합이 고르는
 * 템플릿 자리에 넣고 전개하므로 초안에 새로 생긴 이미지 자리도 원본을 찾는다. 빼먹은 축(shot·locale·device)은 그 축의 첫 값이다.
 * 전개 오류(원본·문구 없음)는 막지 않는다 — 미리보기는 렌더러가 자리표시로 그린다. 입력 조립은 작업 큐와 같은 templateRenderInput 이다.
 * sources 는 그 조합(장이 있으면 그 장, 없으면 프로필)의 매핑을 이 렌더에서만 덮는다. 이름은 이 프로젝트의 원본 목록에서만 찾는다.
 */
export async function buildRenderInput(
  org: Org,
  project: string,
  combo: RenderCombo,
  overrides: RenderOverrides,
  sources?: SourceMapping,
): Promise<{ out: ExpandedOutput; input: RenderInput }> {
  // 한 번에 읽고 연결을 놓은 뒤에 그린다.
  const { stored, presets, names, loaded, index } = await org.run(async (t) => ({
    stored: await configs.current(t, project),
    presets: await presetRegistry(t),
    names: await templateNames(t, project),
    loaded: await loadProjectTemplates(t, org.blobs, project),
    index: await sourceIndex(t, project),
  }))
  if (!stored) throw new ComboError('프로젝트 설정이 없습니다')
  let config
  try {
    config = parseProjectConfig(JSON.parse(stored.json), presets, { templateNames: names })
  } catch (e) {
    if (e instanceof ConfigError) throw new ComboError(`저장된 설정을 읽을 수 없습니다: ${e.message}`)
    throw e
  }
  let profile = config.profiles[combo.profile]
  if (!profile) throw new ComboError(`프로필이 없습니다: ${combo.profile}`)
  const preset = presets.get(profile.preset)
  if (preset?.kind !== 'template') throw new ComboError(`템플릿을 사용하지 않는 프리셋은 미리 볼 수 없습니다: ${profile.preset}`)

  const templates = { ...loaded.templates }
  let shot = combo.shot !== undefined ? profile.shots?.find((s) => s.id === combo.shot) : profile.shots?.[0]
  if (sources && Object.keys(sources).length > 0) {
    // 설정 사본만 고친다. 저장된 설정과 다른 조합은 그대로다.
    if (shot) {
      const patched = { ...shot, sources: { ...shot.sources, ...sources } }
      profile = { ...profile, shots: profile.shots!.map((s) => (s === shot ? patched : s)) }
      shot = patched
    } else {
      profile = { ...profile, sources: { ...profile.sources, ...sources } }
    }
    config = { ...config, profiles: { ...config.profiles, [combo.profile]: profile } }
  }
  const templateId = templateFor(profile, shot, preset)
  if (overrides.template && templateId !== undefined) templates[templateId] = overrides.template

  const out = expandProfile(combo.profile, config, index, { presets, templates, fontHashes: [] }).find(
    (o) =>
      (combo.shot === undefined || o.key.shot === combo.shot) &&
      (combo.locale === undefined || o.key.locale === combo.locale) &&
      (combo.device === undefined || o.key.device === combo.device),
  )
  if (!out) throw new ComboError(`${combo.profile} 프로필에 없는 조합입니다: ${JSON.stringify(combo)}`)
  const input = await templateRenderInput(out, await generateContext(org, project, templates), overrides)
  return { out, input }
}
