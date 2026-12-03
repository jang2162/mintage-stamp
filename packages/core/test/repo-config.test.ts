import example from './fixtures/repo-config.example.json' with { type: 'json' }
import { ConfigError } from '../src/project-config.ts'
import { parseRepoConfig } from '../src/repo-config.ts'

function variant(edit: (m: any) => void): unknown {
  const m = structuredClone(example) as any
  edit(m)
  return m
}

function issuesOf(json: unknown) {
  try {
    parseRepoConfig(json)
  } catch (e) {
    expect(e).toBeInstanceOf(ConfigError)
    return (e as ConfigError).issues
  }
  throw new Error('expected ConfigError')
}

const UNSAFE = ['/etc/x.png', '../x.png', 'a/../../b.png', 'a/..', 'a\\b.png', 'C:x.png', 'c:/x.png']
const SAFE = ['og.png', 'public/og.png', 'a..b/og.png', './og.png', 'public/']

describe('parseRepoConfig', () => {
  it('repo config parses spec example', () => {
    const c = parseRepoConfig(example)
    expect(c.server).toBe('https://mintage.example.com')
    expect(c.project).toBe('tote-notes')
    expect(c.capture).toBe('pnpm capture')
    expect(c.sources.logo).toBe('brand/logo.svg')
    expect(c.outputs.favicon).toBe('public/')
    expect(c).not.toHaveProperty('$schema')
  })

  it('sources, outputs and capture are optional', () => {
    const c = parseRepoConfig({ server: 's', project: 'p' })
    expect(c).toEqual({ server: 's', project: 'p', sources: {}, outputs: {} })
    expect(parseRepoConfig({ server: 's', project: 'p', sources: {}, outputs: {} }).outputs).toEqual({})
  })

  it('rejects bad project slug', () => {
    expect(issuesOf(variant((m) => (m.project = 'Bad_Name')))[0]!.path).toBe('project')
  })

  it('source keys follow SLOT_PATTERN (R21)', () => {
    expect(issuesOf(variant((m) => (m.sources['my logo'] = 'brand/logo.svg'))).map((i) => i.path)).toEqual(['sources.my logo'])
  })

  it('output keys follow the profile name rule', () => {
    expect(issuesOf(variant((m) => (m.outputs['bad name'] = 'x.png'))).map((i) => i.path)).toEqual(['outputs.bad name'])
  })

  it('repo config rejects unsafe output path', () => {
    for (const out of UNSAFE) {
      expect(issuesOf(variant((m) => (m.outputs['readme-banner'] = out))).map((i) => i.path)).toEqual(['outputs.readme-banner'])
    }
    for (const out of SAFE) {
      expect(() => parseRepoConfig(variant((m) => (m.outputs['readme-banner'] = out)))).not.toThrow()
    }
  })

  it('rejects unsafe source paths, shared and per locale', () => {
    for (const bad of UNSAFE) {
      expect(issuesOf(variant((m) => (m.sources.logo = bad))).map((i) => i.path)).toEqual(['sources.logo'])
      expect(issuesOf(variant((m) => (m.sources['screen-home'].en = bad))).map((i) => i.path)).toEqual(['sources.screen-home.en'])
    }
  })

  it('rejects bad locale keys in sources', () => {
    expect(issuesOf(variant((m) => (m.sources['screen-home'] = { EN: 'a.png' })))[0]!.path).toMatch(/^sources\.screen-home/)
  })

  it('rejects server-side and unknown keys', () => {
    for (const key of ['profiles', 'locales', 'defaultLocale', 'templates', 'token', 'extra']) {
      expect(issuesOf(variant((m) => (m[key] = {})))[0]!.path).toBe('')
    }
  })

  it('reports all problems at once', () => {
    const issues = issuesOf(
      variant((m) => {
        m.outputs.favicon = '/abs/'
        m.sources.logo = '../logo.svg'
      }),
    )
    expect(issues.map((i) => i.path).sort()).toEqual(['outputs.favicon', 'sources.logo'])
  })
})
