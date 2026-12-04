import type { Preset, PresetInfo, PresetRegistry } from '@mintage/core/light'

/** GET /presets 의 목록을 core 함수가 받는 레지스트리로. */
export function presetRegistry(list: PresetInfo[]): PresetRegistry {
  const byId = new Map<string, Preset>(list.map((p) => [p.id, p]))
  return { get: (id) => byId.get(id), list: () => [...byId.values()] }
}
