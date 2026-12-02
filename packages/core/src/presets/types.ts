export type PresetKind = 'template' | 'resize' | 'favicon'

// name 은 {shot}·{device} 가 붙기 전의 기본 파일 이름이다.
export type OutputSpec = { name: string; width: number; height: number; format: 'png' | 'jpeg'; alpha: boolean }

export type DeviceSpec = {
  title: string
  width: number
  height: number
  frame: { radius: number; bezel: number; color: string }
}

export type Preset = {
  id: string
  version: number
  target: 'favicon' | 'logo' | 'github' | 'web' | 'appstore' | 'custom'
  title: string
  kind: PresetKind
  localized: boolean
  outputs: OutputSpec[]
  devices?: Record<string, DeviceSpec>
  defaultTemplate?: string
  constraints?: { minCount?: number; maxCount?: number }
  localeMap?: Record<string, string>
  sources: { url: string; checkedAt: string }[]
}

export type PresetRegistry = { get(id: string): Preset | undefined; list(): Preset[] }
