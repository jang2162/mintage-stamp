export const CORE_VERSION = '0.1.0'

export { canonicalJson, fingerprint, RENDERER_VERSION, sha256Hex } from './hash.ts'
export type { FingerprintInput } from './hash.ts'

export { isLocaleCode, isLocalizedMap, LOCALE_PATTERN } from './locale.ts'
export type { Localized } from './locale.ts'

export { ConfigError, MAX_CUSTOM_SIDE, parseProjectConfig, PROJECT_PATTERN, SLOT_PATTERN } from './project-config.ts'
export type { ConfigIssue, ProfileConfig, ProjectConfig, ShotDecl } from './project-config.ts'
export { parseRepoConfig, repoPathProblem } from './repo-config.ts'
export type { RepoConfig } from './repo-config.ts'
export { groupOutputsByProfile, profileAxes, resolveOutputPath, suggestOutputPath, suggestOutputs } from './output-path.ts'
export type { OutputAxes } from './output-path.ts'

export { builtinPresets } from './presets/data.ts'
export { formatPresetTable } from './presets/table.ts'
export { CUSTOM_PRESET_PREFIX, mergeRegistry, parsePresetDef, toPreset } from './presets/custom.ts'
export type { PresetDef } from './presets/custom.ts'
export type { DeviceSpec, OutputSpec, Preset, PresetKind, PresetRegistry } from './presets/types.ts'

export { builtinTemplates } from './template/builtin.ts'
export { parseTemplate, TemplateError, templateAssets, templateSlots, templateVars } from './template/schema.ts'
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
  TemplateIssue,
  TextLayer,
} from './template/schema.ts'
export { deviceScreenStyle, layerStyle } from './template/style.ts'
export type { Style, StyleContext } from './template/style.ts'

export { resolveFontNames } from './font-names.ts'
export { FontError, FontSet, loadBundledFonts, MissingGlyphError, parseFontFile } from './fonts.ts'
export type { FontFace } from './fonts.ts'

export { RenderError, renderTemplate } from './render/template.ts'
export type { MissingInputs, RenderInput, RenderResult } from './render/template.ts'
export { finishImage, pngChunkTypes } from './render/finish.ts'

export { generateOutput, renderTemplateOutput, templateRenderInput } from './generate/index.ts'
export type { GenerateContext, GeneratedFile, RenderOverrides } from './generate/index.ts'

export { expandProfile, expandProject, outputKeyId } from './expand.ts'
export { presetSlots, profileTemplateId, requiredSourceSlots } from './source-slots.ts'
export { templateFor } from './template/select.ts'
export { missingInputs, setShotSource, setTextValue, templateReferences, templateUsers } from './config-edit.ts'
export type { MissingCombo } from './config-edit.ts'
export type { ExpandContext, ExpandedOutput, OutputKey, SourceIndex } from './expand.ts'

export { API_LEVEL, ORG_BASE, readApiError } from './api.ts'
export type {
  ApiError,
  AssetInfo,
  ConfigResponse,
  ConfigSaveResponse,
  ConfigVersionInfo,
  CustomPresetResponse,
  FontInfo,
  HealthResponse,
  ListResponse,
  JobsResponse,
  ManifestPushResponse,
  OutputFile,
  OutputInfo,
  OutputStatus,
  PresetInfo,
  PresetSaveResponse,
  PresetUser,
  ProjectDetail,
  ProjectSummary,
  SourceInfo,
  SourceVersionInfo,
  TemplateInfo,
  TemplateSaveResponse,
  TemplateUser,
  TemplateVersionInfo,
  TokenInfo,
} from './api.ts'
