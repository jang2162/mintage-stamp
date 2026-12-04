import * as light from '../src/light.ts'
import * as core from '../src/index.ts'
import type { ProjectConfig } from '../src/project-config.ts'
import { builtinPresets } from '../src/presets/data.ts'
import { requiredSourceSlots } from '../src/source-slots.ts'
import type { TemplateDoc } from '../src/template/schema.ts'
import { builtinTemplates } from '../src/template/builtin.ts'

const config = (profiles: ProjectConfig['profiles']): ProjectConfig => ({ locales: ['en'], defaultLocale: 'en', profiles })

const IMAGE_TEMPLATE: TemplateDoc = {
  size: [100, 100],
  layers: [
    { type: 'image', slot: 'hero' },
    { type: 'image', slot: 'badge' },
  ],
} as TemplateDoc

describe('requiredSourceSlots', () => {
  it('favicon profile without mapping needs icon', () => {
    expect(requiredSourceSlots(config({ fav: { preset: 'favicon' } }), builtinPresets, {})).toEqual([{ slot: 'icon', profiles: ['fav'] }])
  })

  it('resize profile needs logo but not the optional logo-dark', () => {
    expect(requiredSourceSlots(config({ mark: { preset: 'logo' } }), builtinPresets, {})).toEqual([{ slot: 'logo', profiles: ['mark'] }])
  })

  it('template profile needs the template image slots', () => {
    const slots = requiredSourceSlots(config({ og: { preset: 'web/og', template: 'project/hero' } }), builtinPresets, {
      'project/hero': IMAGE_TEMPLATE,
    })
    expect(slots).toEqual([
      { slot: 'badge', profiles: ['og'] },
      { slot: 'hero', profiles: ['og'] },
    ])
  })

  it('default template of the preset is used when the profile names none', () => {
    const slots = requiredSourceSlots(config({ og: { preset: 'web/og' } }), builtinPresets, builtinTemplates)
    const expected = core.templateSlots(builtinTemplates[builtinPresets.get('web/og')!.defaultTemplate!]!)
    expect(slots.map((s) => s.slot)).toEqual([...expected].sort())
  })

  it('explicit mapping overrides the slot name', () => {
    const slots = requiredSourceSlots(config({ fav: { preset: 'favicon', sources: { icon: 'brand-mark' } } }), builtinPresets, {})
    expect(slots).toEqual([{ slot: 'brand-mark', profiles: ['fav'] }])
  })

  it('shots map slots per shot and profiles are merged per source', () => {
    const slots = requiredSourceSlots(
      config({
        a: {
          preset: 'web/og',
          template: 'project/hero',
          sources: { badge: 'logo' },
          shots: [
            { id: 'one', sources: { hero: 'screen-one' } },
            { id: 'two', sources: { hero: 'screen-two' } },
          ],
        },
        b: { preset: 'logo' },
      }),
      builtinPresets,
      { 'project/hero': IMAGE_TEMPLATE },
    )
    expect(slots).toEqual([
      { slot: 'logo', profiles: ['a', 'b'] },
      { slot: 'screen-one', profiles: ['a'] },
      { slot: 'screen-two', profiles: ['a'] },
    ])
  })

  it('requiredSourceSlots follows shot template', () => {
    const SINGLE = { size: [100, 100], layers: [{ type: 'image', slot: 'hero' }] } as TemplateDoc
    const slots = requiredSourceSlots(
      config({
        a: {
          preset: 'web/og',
          template: 'project/single',
          shots: [{ id: 'one' }, { id: 'two', template: 'project/hero', sources: { badge: 'badge-two' } }],
        },
      }),
      builtinPresets,
      { 'project/hero': IMAGE_TEMPLATE, 'project/single': SINGLE },
    )
    expect(slots).toEqual([
      { slot: 'badge-two', profiles: ['a'] },
      { slot: 'hero', profiles: ['a'] },
    ])
  })

  it('unknown preset or template contributes nothing', () => {
    const slots = requiredSourceSlots(
      config({ x: { preset: 'nope' }, y: { preset: 'web/og', template: 'project/missing' } }),
      builtinPresets,
      {},
    )
    expect(slots).toEqual([])
  })

  it('is exported from index and light', () => {
    expect(core.requiredSourceSlots).toBe(requiredSourceSlots)
    expect(light.requiredSourceSlots).toBe(requiredSourceSlots)
    // 웹 설정 화면이 프로필마다 원본 자리·변수 칸을 그리는 데 쓴다.
    expect(light.presetSlots).toBe(core.presetSlots)
    expect(light.templateSlots).toBe(core.templateSlots)
    expect(light.templateVars).toBe(core.templateVars)
  })
})
