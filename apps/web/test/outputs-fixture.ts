import { outputKeyId, type OutputInfo, type OutputKey } from '@mintage/core/light'

/** 산출물 행 하나. 기본은 완료된 PNG 한 장이다. */
export function output(k: Partial<OutputKey> & { profile: string }, o: Partial<OutputInfo> = {}): OutputInfo {
  const key: OutputKey = { shot: null, device: null, locale: null, ...k }
  const name = `${key.profile}.png`
  return {
    id: outputKeyId(key),
    key,
    status: 'done',
    bundle: false,
    localeDir: key.locale,
    format: 'png',
    fingerprint: `fp-${outputKeyId(key)}`,
    files: [{ name, hash: 'a'.repeat(64), contentType: 'image/png', size: 2048 }],
    filesFingerprint: `fp-${outputKeyId(key)}`,
    notes: [],
    error: null,
    updatedAt: '2026-12-01T10:00:00.000Z',
    ...o,
  }
}

/**
 * CLI 의 「init connects to existing project and suggests outputs」 가 서버에서 받는 산출물 목록과 같은 모양.
 * 그 테스트는 core 의 project-config.example.json 을 올리고 원본을 모두 올린다.
 */
export const INIT_OUTPUTS: OutputInfo[] = [
  output({ profile: 'readme-banner', locale: 'en' }),
  output(
    { profile: 'favicon' },
    {
      bundle: true,
      format: null,
      files: ['favicon.ico', 'icon-192.png'].map((name) => ({ name, hash: 'b'.repeat(64), contentType: 'image/png', size: 512 })),
    },
  ),
  ...['home', 'list'].flatMap((shot) =>
    ['iphone-6.9', 'ipad-13'].flatMap((device) => ['ko', 'en'].map((locale) => output({ profile: 'appstore', shot, device, locale }))),
  ),
]

/** 같은 테스트가 init 결과로 확인하는 값. */
export const INIT_SUGGESTED = {
  appstore: 'assets/appstore/{locale}/{device}-{shot}.png',
  favicon: 'assets/favicon/',
  'readme-banner': 'assets/readme-banner.png',
}
