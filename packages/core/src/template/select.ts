import type { Preset } from '../presets/types.ts'
import type { ProfileConfig, ShotDecl } from '../project-config.ts'

/**
 * 한 조합(장)이 쓰는 템플릿 id: 장의 template → 프로필의 template → 프리셋 기본.
 * 템플릿 종류가 아닌 프리셋(파비콘·로고)은 템플릿을 쓰지 않으므로 undefined.
 * 전개·지문·원본 자리·쓰는 곳 계산이 모두 이 함수 하나로 고른다.
 */
export function templateFor(profile: ProfileConfig, shot: ShotDecl | undefined, preset: Preset): string | undefined {
  if (preset.kind !== 'template') return undefined
  return shot?.template ?? profile.template ?? preset.defaultTemplate
}
