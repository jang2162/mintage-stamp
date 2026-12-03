import type { DeviceSpec, OutputSpec, Preset, PresetRegistry } from './types.ts'

const CHECKED_AT = '2026-12-03'

const src = (url: string) => ({ url, checkedAt: CHECKED_AT })

const APPLE_SCREENSHOTS = src('https://developer.apple.com/help/app-store-connect/reference/screenshot-specifications/')
const GITHUB_SOCIAL = src(
  'https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/customizing-your-repositorys-social-media-preview',
)
const FAVICON_GENERATOR = src('https://www.npmjs.com/package/@realfavicongenerator/generate-favicon/v/0.9.0')

const png = (name: string, width: number, height: number, alpha = true): OutputSpec => ({
  name,
  width,
  height,
  format: 'png',
  alpha,
})

// 허용 크기가 여럿이면 가장 큰 세로 크기를 둔다. 프레임 값은 도형으로 그릴 때 쓰는 화면 픽셀 단위다.
const appstoreDevices: Record<string, DeviceSpec> = {
  'iphone-6.9': {
    title: 'iPhone 6.9" (Dynamic Island, large)',
    width: 1320,
    height: 2868,
    frame: { radius: 180, bezel: 48, color: '#1c1c1e' },
  },
  'ipad-13': {
    title: 'iPad 13"',
    width: 2064,
    height: 2752,
    frame: { radius: 96, bezel: 72, color: '#1c1c1e' },
  },
}

const presets: Preset[] = [
  {
    id: 'favicon',
    version: 1,
    target: 'favicon',
    title: 'Favicon set',
    kind: 'favicon',
    localized: false,
    // 실제 파일 목록은 생성기가 정한다. 이 항목은 원본을 맞출 기준 크기다.
    outputs: [png('favicon', 512, 512)],
    sources: [FAVICON_GENERATOR],
  },
  {
    id: 'logo',
    version: 1,
    target: 'logo',
    title: 'Logo PNG sizes',
    kind: 'resize',
    localized: false,
    outputs: [16, 32, 64, 128, 256, 512, 1024].map((s) => png(`logo-${s}.png`, s, s)),
    sources: [src('https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/link#sizes')],
  },
  {
    id: 'github/social-preview',
    version: 1,
    target: 'github',
    title: 'GitHub social preview',
    kind: 'template',
    localized: true,
    outputs: [png('social-preview.png', 1280, 640)],
    defaultTemplate: 'builtin/banner-basic',
    sources: [GITHUB_SOCIAL],
  },
  {
    id: 'github/readme-banner',
    version: 1,
    target: 'github',
    title: 'README banner',
    kind: 'template',
    localized: true,
    outputs: [png('readme-banner.png', 1280, 320)],
    defaultTemplate: 'builtin/banner-basic',
    sources: [GITHUB_SOCIAL],
  },
  {
    id: 'web/og',
    version: 1,
    target: 'web',
    title: 'Open Graph image',
    kind: 'template',
    localized: true,
    outputs: [png('og.png', 1200, 630)],
    defaultTemplate: 'builtin/og-basic',
    sources: [src('https://ogp.me/'), src('https://developers.facebook.com/docs/sharing/webmasters/images/')],
  },
  {
    id: 'web/hero',
    version: 1,
    target: 'web',
    title: 'Web hero image',
    kind: 'template',
    localized: true,
    outputs: [png('hero.png', 1920, 1080)],
    sources: [src('https://developer.mozilla.org/en-US/docs/Web/HTML/Guides/Responsive_images')],
  },
  {
    id: 'appstore',
    version: 1,
    target: 'appstore',
    title: 'App Store screenshots',
    kind: 'template',
    localized: true,
    // 크기는 산출 시점에 devices 의 값으로 덮어쓴다.
    outputs: [png('screenshot', 1320, 2868, false)],
    devices: appstoreDevices,
    defaultTemplate: 'builtin/appstore-frame',
    constraints: { minCount: 1, maxCount: 10 },
    localeMap: { en: 'en-US', ko: 'ko', ja: 'ja', 'zh-Hans': 'zh-Hans' },
    sources: [APPLE_SCREENSHOTS, src('https://docs.fastlane.tools/actions/deliver/')],
  },
  {
    id: 'custom',
    version: 1,
    target: 'custom',
    title: 'Custom',
    kind: 'template',
    localized: true,
    // 크기·형식은 프로필의 size·format 으로 정한다(expandProfile 이 출력 하나를 만든다).
    outputs: [],
    sources: [src('https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Formats/Image_types')],
  },
]

const byId = new Map(presets.map((p) => [p.id, p]))

export const builtinPresets: PresetRegistry = {
  get: (id) => byId.get(id),
  list: () => [...presets],
}
