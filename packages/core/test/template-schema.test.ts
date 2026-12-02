import { TemplateError, parseTemplate, templateSlots, templateVars } from '../src/template/schema.ts'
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
})
