import { ConfigError, expandProfile, parseProjectConfig, templateFor, templateRenderInput } from '@mintage/core'
import type { ExpandedOutput, FontSet, GenerateContext, RenderInput, RenderOverrides, TemplateDoc } from '@mintage/core'
import type { BlobStore } from './blobs.ts'
import type { Db } from './db.ts'
import { loadFontSet, loadProjectTemplates, sourceIndex, templateNames } from './reconcile.ts'
import * as assets from './repo/assets.ts'
import * as configs from './repo/configs.ts'
import * as fontsRepo from './repo/fonts.ts'
import { presetRegistry } from './repo/presets.ts'

let fontCache: { key: string; set: Promise<FontSet> } | undefined

/** 등록 폰트 목록이 같으면 이전 FontSet 을 다시 쓴다(작업 큐와 미리보기가 함께 쓴다). 실패한 적재는 남기지 않는다. */
export function cachedFontSet(db: Db, blobs: BlobStore): Promise<FontSet> {
  const key = JSON.stringify(fontsRepo.list(db))
  if (fontCache?.key !== key) {
    const set = loadFontSet(db, blobs).then((r) => r.fonts)
    set.catch(() => {
      if (fontCache?.set === set) fontCache = undefined
    })
    fontCache = { key, set }
  }
  return fontCache.set
}

/** 한 프로젝트의 원본·자산 blob 과 폰트로 그리는 문맥. 자산은 그 프로젝트에 올린 것만 읽는다. */
export async function generateContext(
  db: Db,
  blobs: BlobStore,
  project: string,
  templates: Record<string, TemplateDoc>,
): Promise<GenerateContext> {
  return {
    loadBlob: async (hash) => blobs.get(hash),
    loadAsset: async (hash) => {
      const row = assets.get(db, project, hash)
      if (!row) throw new Error(`이 프로젝트에 없는 자산이다: ${hash}`)
      return { bytes: blobs.get(hash), contentType: row.contentType }
    },
    fonts: await cachedFontSet(db, blobs),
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

/**
 * 현재 설정·원본으로 조합 하나를 전개하고 그 출력의 렌더 입력을 만든다. 초안 템플릿(overrides.template)은 그 조합이 고르는
 * 템플릿 자리에 넣고 전개하므로 초안에 새로 생긴 이미지 자리도 원본을 찾는다. 빼먹은 축(shot·locale·device)은 그 축의 첫 값이다.
 * 전개 오류(원본·문구 없음)는 막지 않는다 — 미리보기는 렌더러가 자리표시로 그린다. 입력 조립은 작업 큐와 같은 templateRenderInput 이다.
 */
export async function buildRenderInput(
  db: Db,
  blobs: BlobStore,
  project: string,
  combo: RenderCombo,
  overrides: RenderOverrides,
): Promise<{ out: ExpandedOutput; input: RenderInput }> {
  const stored = configs.current(db, project)
  if (!stored) throw new ComboError('프로젝트 설정이 없다')
  const presets = presetRegistry(db)
  let config
  try {
    config = parseProjectConfig(JSON.parse(stored.json), presets, { templateNames: templateNames(db, project) })
  } catch (e) {
    if (e instanceof ConfigError) throw new ComboError(`저장된 설정을 읽을 수 없다: ${e.message}`)
    throw e
  }
  const profile = config.profiles[combo.profile]
  if (!profile) throw new ComboError(`프로필이 없다: ${combo.profile}`)
  const preset = presets.get(profile.preset)
  if (preset?.kind !== 'template') throw new ComboError(`템플릿 프리셋이 아니라 그릴 수 없다: ${profile.preset}`)

  const templates = { ...loadProjectTemplates(db, blobs, project).templates }
  const shot = combo.shot !== undefined ? profile.shots?.find((s) => s.id === combo.shot) : profile.shots?.[0]
  const templateId = templateFor(profile, shot, preset)
  if (overrides.template && templateId !== undefined) templates[templateId] = overrides.template

  const out = expandProfile(combo.profile, config, sourceIndex(db, project), { presets, templates, fontHashes: [] }).find(
    (o) =>
      (combo.shot === undefined || o.key.shot === combo.shot) &&
      (combo.locale === undefined || o.key.locale === combo.locale) &&
      (combo.device === undefined || o.key.device === combo.device),
  )
  if (!out) throw new ComboError(`프로필 ${combo.profile} 에 없는 조합이다: ${JSON.stringify(combo)}`)
  const input = await templateRenderInput(out, await generateContext(db, blobs, project, templates), overrides)
  return { out, input }
}
