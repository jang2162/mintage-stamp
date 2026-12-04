import { TemplateError, parseTemplate, templateAssets, templateSlots, templateVars } from '../src/template/schema.ts'
import { builtinTemplates } from '../src/template/builtin.ts'

function issuesOf(json: unknown) {
  try {
    parseTemplate(json)
  } catch (e) {
    expect(e).toBeInstanceOf(TemplateError)
    return (e as TemplateError).issues
  }
  throw new Error('expected TemplateError')
}

describe('template schema', () => {
  it('builtin templates parse', () => {
    expect(Object.keys(builtinTemplates).sort()).toEqual(['builtin/appstore-frame', 'builtin/banner-basic', 'builtin/og-basic'])
    for (const doc of Object.values(builtinTemplates)) {
      expect(() => parseTemplate(doc)).not.toThrow()
    }
  })

  it('appstore-frame requires slot screen and var title', () => {
    const doc = builtinTemplates['builtin/appstore-frame']
    expect(templateSlots(doc)).toEqual(['screen'])
    expect(templateVars(doc)).toContain('title')
  })

  it('banner-basic uses brand.background and brand.foreground; og-basic has only title', () => {
    expect(templateVars(builtinTemplates['builtin/banner-basic']).sort()).toEqual(['brand.background', 'brand.foreground', 'title'])
    expect(templateVars(builtinTemplates['builtin/og-basic'])).toEqual(['title'])
  })

  it('vars inside fill are reported', () => {
    const doc = parseTemplate({ layers: [{ type: 'rect', fill: '{{background}}' }] })
    expect(templateVars(doc)).toEqual(['background'])
  })

  it('rejects unknown layer type', () => {
    const issues = issuesOf({ layers: [{ type: 'blob' }] })
    expect(issues.map((i) => i.path)).toContain('layers.0.type')
  })

  it('rejects text without font', () => {
    const issues = issuesOf({ layers: [{ type: 'text', var: 'title', x: 0, y: 0, size: 20 }] })
    expect(issues.map((i) => i.path)).toContain('layers.0.font')
  })

  it('schema accepts rotate opacity name locked', () => {
    const common = { rotate: 30, opacity: 0.5, name: '배경', locked: true }
    const doc = parseTemplate({
      layers: [
        { type: 'rect', fill: '#fff', ...common },
        { type: 'image', slot: 'logo', ...common },
        { type: 'text', var: 'title', x: 0, y: 0, font: 'Pretendard', size: 20, ...common },
        { type: 'device-frame', slot: 'screen', x: 0, y: 0, h: 100, ...common },
      ],
    })
    expect(doc.layers.map((l) => [l.rotate, l.opacity, l.name, l.locked])).toEqual(Array(4).fill([30, 0.5, '배경', true]))
  })

  it('schema rejects opacity outside 0..1', () => {
    expect(issuesOf({ layers: [{ type: 'rect', fill: '#fff', opacity: 1.5 }] }).map((i) => i.path)).toContain('layers.0.opacity')
  })

  it('schema accepts image with asset instead of slot', () => {
    const doc = parseTemplate({ layers: [{ type: 'image', asset: 'a'.repeat(64) }] })
    expect(templateSlots(doc)).toEqual([])
    expect(templateAssets(doc)).toEqual(['a'.repeat(64)])
  })

  it('schema rejects image with both slot and asset', () => {
    expect(issuesOf({ layers: [{ type: 'image', slot: 'logo', asset: 'a'.repeat(64) }] }).length).toBeGreaterThan(0)
    expect(issuesOf({ layers: [{ type: 'image' }] }).length).toBeGreaterThan(0)
  })

  it('schema rejects asset that is not a sha256', () => {
    expect(issuesOf({ layers: [{ type: 'image', asset: 'logo.png' }] }).length).toBeGreaterThan(0)
  })

  it('schema accepts linear gradient fill and reports vars in stops', () => {
    const fill = {
      type: 'linear',
      angle: 90,
      stops: [
        { offset: 0, color: '{{brand.a}}' },
        { offset: 1, color: '#000' },
      ],
    }
    const doc = parseTemplate({ layers: [{ type: 'rect', fill }] })
    expect(doc.layers[0]).toMatchObject({ fill })
    expect(templateVars(doc)).toEqual(['brand.a'])
  })

  it('schema rejects gradient with one stop', () => {
    const fill = { type: 'linear', angle: 0, stops: [{ offset: 0, color: '#fff' }] }
    expect(issuesOf({ layers: [{ type: 'rect', fill }] }).map((i) => i.path)).toContain('layers.0.fill.stops')
  })

  it('schema rejects gradient offset outside 0..1', () => {
    const fill = {
      type: 'linear',
      angle: 0,
      stops: [
        { offset: 0, color: '#fff' },
        { offset: 2, color: '#000' },
      ],
    }
    expect(issuesOf({ layers: [{ type: 'rect', fill }] }).length).toBeGreaterThan(0)
  })

  it('existing builtin templates still parse', () => {
    for (const doc of Object.values(builtinTemplates)) expect(parseTemplate(doc)).toEqual(doc)
  })
})
