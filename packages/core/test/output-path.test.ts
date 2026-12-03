import type { OutputInfo } from '../src/api.ts'
import * as core from '../src/index.ts'
import * as light from '../src/light.ts'
import { outputKeyId, type OutputKey } from '../src/output-key.ts'
import { groupOutputsByProfile, profileAxes, resolveOutputPath, suggestOutputPath, suggestOutputs } from '../src/output-path.ts'

const NO_AXES = { locale: false, device: false, shot: false }
const ALL_AXES = { locale: true, device: true, shot: true }

const key = (k: Partial<OutputKey> = {}): OutputKey => ({ profile: 'p', shot: null, device: null, locale: null, ...k })

const screenshot = {
  key: key({ profile: 'appstore', shot: 'home', device: 'iphone-6.9', locale: 'en' }),
  bundle: false,
  localeDir: 'en-US',
}
const favicon = { key: key({ profile: 'favicon' }), bundle: true, localeDir: null }
const bundleAll = { key: key({ profile: 'fav', shot: 's1', device: 'd1', locale: 'en' }), bundle: true, localeDir: 'en-US' }
const banner = { key: key({ profile: 'readme-banner', locale: 'en' }), bundle: false, localeDir: 'en' }

describe('resolveOutputPath', () => {
  it('directory appends the file name', () => {
    expect(resolveOutputPath('public/', { name: 'favicon.ico' }, favicon, NO_AXES)).toEqual({ path: 'public/favicon.ico' })
    expect(resolveOutputPath('docs/images/', { name: 'readme-banner.png' }, banner, NO_AXES)).toEqual({
      path: 'docs/images/readme-banner.png',
    })
  })

  it('pattern fills placeholders with localeDir, device and shot', () => {
    expect(
      resolveOutputPath('fastlane/screenshots/{locale}/{device}-{shot}.png', { name: 'screenshot.png' }, screenshot, ALL_AXES),
    ).toEqual({ path: 'fastlane/screenshots/en-US/iphone-6.9-home.png' })
  })

  it('plain file pattern is used as is', () => {
    expect(resolveOutputPath('docs/images/banner.png', { name: 'readme-banner.png' }, banner, NO_AXES)).toEqual({
      path: 'docs/images/banner.png',
    })
  })

  it('{name} is the file name without extension', () => {
    expect(resolveOutputPath('assets/{name}.png', { name: 'readme-banner.png' }, banner, NO_AXES)).toEqual({
      path: 'assets/readme-banner.png',
    })
    expect(resolveOutputPath('a/{name}-x.webp', { name: 'noext' }, banner, NO_AXES)).toEqual({ path: 'a/noext-x.webp' })
  })

  it('directory patterns fill placeholders too', () => {
    expect(resolveOutputPath('shots/{locale}/', { name: 'screenshot.png' }, screenshot, { ...NO_AXES, locale: true })).toEqual({
      path: 'shots/en-US/screenshot.png',
    })
  })

  it('bundle directory with placeholders fills them', () => {
    expect(resolveOutputPath('assets/fav/{locale}/{device}/{shot}/', { name: 'favicon.ico' }, bundleAll, ALL_AXES)).toEqual({
      path: 'assets/fav/en-US/d1/s1/favicon.ico',
    })
  })

  it('bundle directory missing a needed placeholder is an error', () => {
    const r = resolveOutputPath('assets/fav/', { name: 'favicon.ico' }, bundleAll, { ...NO_AXES, shot: true })
    expect((r as { error: string }).error).toContain('{shot}')
  })

  it('bundle with a file pattern is an error', () => {
    const r = resolveOutputPath('public/favicon.ico', { name: 'favicon.ico' }, favicon, NO_AXES)
    expect(r).toHaveProperty('error')
    expect((r as { error: string }).error).toContain('/')
  })

  it('missing {locale} with several locales is an error', () => {
    const r = resolveOutputPath('fastlane/{device}-{shot}.png', { name: 'screenshot.png' }, screenshot, ALL_AXES)
    expect((r as { error: string }).error).toContain('{locale}')
  })

  it('missing {device} or {shot} with several values is an error', () => {
    expect((resolveOutputPath('f/{locale}/{shot}.png', { name: 's.png' }, screenshot, ALL_AXES) as { error: string }).error).toContain(
      '{device}',
    )
    expect((resolveOutputPath('f/{locale}/{device}.png', { name: 's.png' }, screenshot, ALL_AXES) as { error: string }).error).toContain(
      '{shot}',
    )
    expect((resolveOutputPath('public/', { name: 'favicon.ico' }, favicon, ALL_AXES) as { error: string }).error).toContain('{locale}')
  })

  it('a single value on an axis needs no placeholder', () => {
    expect(resolveOutputPath('f/shot.png', { name: 's.png' }, screenshot, NO_AXES)).toEqual({ path: 'f/shot.png' })
  })

  it('placeholder without a value is an error', () => {
    expect(resolveOutputPath('f/{device}.png', { name: 'b.png' }, banner, NO_AXES)).toHaveProperty('error')
    expect(resolveOutputPath('f/{locale}.png', { name: 'b.png' }, { ...banner, localeDir: null }, NO_AXES)).toHaveProperty('error')
  })

  it('refuses file names and results that leave the directory', () => {
    for (const name of ['../x.png', 'a/b.png', 'a\\b.png', '..', '']) {
      expect(resolveOutputPath('public/', { name }, favicon, NO_AXES), name).toHaveProperty('error')
    }
    expect(resolveOutputPath('{locale}/x.png', { name: 'x.png' }, { ...banner, localeDir: '..' }, NO_AXES)).toHaveProperty('error')
  })
})

describe('suggestOutputPath', () => {
  it('bundle → assets/<profile>/ plus a directory per present axis', () => {
    expect(suggestOutputPath('favicon', { bundle: true, format: null, axes: NO_AXES })).toBe('assets/favicon/')
    expect(suggestOutputPath('fav', { bundle: true, format: null, axes: ALL_AXES })).toBe('assets/fav/{locale}/{device}/{shot}/')
    expect(suggestOutputPath('fav', { bundle: true, format: null, axes: { ...NO_AXES, shot: true } })).toBe('assets/fav/{shot}/')
  })

  it('template without axes → assets/<profile>.<format>', () => {
    expect(suggestOutputPath('readme-banner', { bundle: false, format: 'png', axes: NO_AXES })).toBe('assets/readme-banner.png')
    expect(suggestOutputPath('hero', { bundle: false, format: 'jpeg', axes: NO_AXES })).toBe('assets/hero.jpeg')
  })

  it('template with axes → only the present axes', () => {
    expect(suggestOutputPath('appstore', { bundle: false, format: 'png', axes: ALL_AXES })).toBe(
      'assets/appstore/{locale}/{device}-{shot}.png',
    )
    expect(suggestOutputPath('og', { bundle: false, format: 'png', axes: { ...NO_AXES, locale: true } })).toBe(
      'assets/og/{locale}/{name}.png',
    )
    expect(suggestOutputPath('s', { bundle: false, format: 'png', axes: { ...NO_AXES, device: true } })).toBe(
      'assets/s/{device}-{name}.png',
    )
    expect(suggestOutputPath('s', { bundle: false, format: 'png', axes: { ...NO_AXES, shot: true } })).toBe('assets/s/{shot}.png')
  })

  it('suggested paths resolve without error', () => {
    const outs = [
      { out: favicon, file: 'favicon.ico', format: null },
      // 묶음도 장·기기·언어 축을 가질 수 있다(예: 장이 둘인 파비콘 프로필).
      { out: bundleAll, file: 'favicon.ico', format: null },
      { out: banner, file: 'readme-banner.png', format: 'png' as const },
      { out: screenshot, file: 'screenshot.png', format: 'png' as const },
    ]
    const axesCases = [NO_AXES, ALL_AXES, { ...NO_AXES, locale: true }, { ...NO_AXES, device: true }, { ...NO_AXES, shot: true }]
    for (const { out, file, format } of outs) {
      for (const axes of axesCases) {
        // 값이 없는 축은 둘 이상일 수 없다.
        if (out === favicon && axes !== NO_AXES) continue
        if (out === banner && (axes.device || axes.shot)) continue
        const pattern = suggestOutputPath(out.key.profile, { bundle: out.bundle, format, axes })
        const r = resolveOutputPath(pattern, { name: file }, out, axes)
        expect(r, `${pattern} ${JSON.stringify(axes)}`).toHaveProperty('path')
      }
    }
  })
})

describe('profileAxes', () => {
  const key = (locale: string | null, device: string | null, shot: string | null): { key: OutputKey } => ({
    key: { profile: 'p', locale, device, shot },
  })

  it('no outputs or one output has no axes', () => {
    expect(profileAxes([])).toEqual({ locale: false, device: false, shot: false })
    expect(profileAxes([key('en', 'phone', 'home')])).toEqual({ locale: false, device: false, shot: false })
  })

  it('an axis counts only when it has two or more distinct values', () => {
    const outs = [key('en', 'phone', 'home'), key('ko', 'phone', 'home'), key('en', 'phone', 'home')]
    expect(profileAxes(outs)).toEqual({ locale: true, device: false, shot: false })
  })

  it('null and a value are two distinct values', () => {
    expect(profileAxes([key(null, 'phone', null), key(null, 'tablet', 'list'), key(null, 'phone', null)])).toEqual({
      locale: false,
      device: true,
      shot: true,
    })
  })
})

describe('groupOutputsByProfile / suggestOutputs', () => {
  const info = (k: Partial<OutputKey>, o: Partial<OutputInfo> = {}): OutputInfo => ({
    id: outputKeyId(key(k)),
    key: key(k),
    status: 'done',
    bundle: false,
    localeDir: k.locale ?? null,
    format: 'png',
    fingerprint: 'f',
    files: [],
    filesFingerprint: null,
    notes: [],
    error: null,
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...o,
  })

  it('groups by profile in server order', () => {
    const a1 = info({ profile: 'a', locale: 'en' })
    const b = info({ profile: 'b' })
    const a2 = info({ profile: 'a', locale: 'ko' })
    const groups = groupOutputsByProfile([a1, b, a2])
    expect([...groups.keys()]).toEqual(['a', 'b'])
    expect(groups.get('a')).toEqual([a1, a2])
  })

  it('suggests one path per profile with outputs, counting failed rows for axes', () => {
    const outputs = [
      info({ profile: 'shots', locale: 'en', device: 'phone', shot: 'home' }),
      info({ profile: 'shots', locale: 'ko', device: 'phone', shot: 'home' }, { status: 'failed', fingerprint: '', format: null }),
      info({ profile: 'icons' }, { bundle: true, format: null }),
      // 전개된 행이 하나도 없는 프로필은 원본이 없어 아직 만들 수 없다.
      info({ profile: 'later', locale: 'en' }, { status: 'failed', fingerprint: '' }),
    ]
    expect(suggestOutputs(outputs)).toEqual({ shots: 'assets/shots/{locale}/{name}.png', icons: 'assets/icons/' })
  })

  it('is exported from index and light', () => {
    expect(typeof suggestOutputs).toBe('function')
    expect(light.suggestOutputs).toBe(suggestOutputs)
    expect(core.suggestOutputs).toBe(suggestOutputs)
    expect(light.groupOutputsByProfile).toBe(groupOutputsByProfile)
    expect(core.groupOutputsByProfile).toBe(groupOutputsByProfile)
  })
})
