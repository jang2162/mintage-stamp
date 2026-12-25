// CLI 와 웹이 번들하는 가벼운 진입점. 렌더러·글꼴·생성기(sharp·satori·resvg·fontkit)와 node 내장을 가져오지 않는다.
// node:crypto 를 쓰는 해시는 @mintage/core/hash 로 따로 낸다.
export { LOCALE_PATTERN } from './locale.ts'
export { ConfigError, parseProjectConfig, PROJECT_PATTERN, SLOT_PATTERN } from './project-config.ts'
export type { ConfigIssue, ProfileConfig, ProjectConfig, ShotDecl } from './project-config.ts'
export { parseRepoConfig } from './repo-config.ts'
export type { RepoConfig } from './repo-config.ts'
export { groupOutputsByProfile, profileAxes, resolveOutputPath, suggestOutputPath, suggestOutputs } from './output-path.ts'
export type { OutputAxes } from './output-path.ts'
export { builtinPresets } from './presets/data.ts'
export { formatPresetTable } from './presets/table.ts'
export { CUSTOM_PRESET_PREFIX, parsePresetDef } from './presets/custom.ts'
export type { PresetDef } from './presets/custom.ts'
export type { Preset, PresetRegistry } from './presets/types.ts'
export { templateAssets, templateSlots, templateVars } from './template/schema.ts'
export type {
  DeviceFrameLayer,
  Fill,
  FontRef,
  ImageLayer,
  Layer,
  LayerCommon,
  LinearGradient,
  RectLayer,
  TemplateDoc,
  TextLayer,
} from './template/schema.ts'
export { deviceScreenStyle, layerStyle } from './template/style.ts'
export type { Style, StyleContext } from './template/style.ts'
export { resolveFontNames } from './font-names.ts'
export { outputKeyId } from './output-key.ts'
export { pickSourceLocale, presetSlots, profileTemplateId, requiredSourceSlots, sourceRef } from './source-slots.ts'
export { templateFor } from './template/select.ts'
export { missingInputs, setShotSource, setTextValue, templateUsers } from './config-edit.ts'
export type { MissingCombo } from './config-edit.ts'
export type { OutputKey } from './output-key.ts'
export { API_LEVEL, ORG_BASE, readApiError } from './api.ts'
export type * from './api.ts'
