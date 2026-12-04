/**
 * TanStack Query 의 키. 프로젝트 안의 것은 모두 ['projects', p, …] 아래에 둬서
 * 쓰기 뒤에 ['projects'] 하나만 무효로 하면 목록·개요·원본이 함께 새로 불린다.
 */
export const queryKeys = {
  projects: ['projects'] as const,
  presets: ['presets'] as const,
  /** 서버 글꼴 목록(FontInfo[]). 프로젝트와 무관하다. */
  fonts: ['fonts'] as const,
  /** 값은 { data: CustomPresetResponse, etag }. 목록 아래에 둬서 presets 를 무효로 하면 함께 새로 불린다. */
  customPreset: (name: string) => ['presets', 'custom', name] as const,
  /** 토큰 목록. 발급 때 받은 평문은 어떤 키에도 넣지 않는다. */
  tokens: ['tokens'] as const,
  project: (p: string) => ['projects', p] as const,
  sources: (p: string) => ['projects', p, 'sources'] as const,
  /** 프로젝트 자산(AssetInfo[]). 템플릿의 자산 그림 레이어가 고른다. */
  assets: (p: string) => ['projects', p, 'assets'] as const,
  sourceVersions: (p: string, slot: string) => ['projects', p, 'sources', slot, 'versions'] as const,
  /** 템플릿 문서. 내장(builtin/…)은 프로젝트와 무관하지만 키를 하나로 두려고 프로젝트 아래에 둔다. */
  templateDoc: (p: string, id: string) => ['projects', p, 'templates', id] as const,
  /** 값은 { doc, version }(내장은 version null). 편집기가 저장 판을 알아야 해서 templateDoc 과 값의 모양이 달라 키를 나눈다. */
  templateWithVersion: (p: string, id: string) => ['projects', p, 'templates', id, 'withVersion'] as const,
  /** 값은 ConfigResponse(본문만, ETag 없음)다. 설정 화면이 ETag 와 함께 쓰려면 configWithEtag 를 쓴다. */
  config: (p: string) => ['projects', p, 'config'] as const,
  /** 값은 { data: ConfigResponse, etag }. 같은 GET 이지만 값의 모양이 config 와 달라 키를 나눈다 — 저장·되돌리기 뒤 둘 다 무효로 한다. */
  configWithEtag: (p: string) => ['projects', p, 'configWithEtag'] as const,
  configVersions: (p: string) => ['projects', p, 'configVersions'] as const,
  templates: (p: string) => ['projects', p, 'templates'] as const,
  outputs: (p: string) => ['projects', p, 'outputs'] as const,
}

/** URL 경로 한 칸에 넣을 값. 프로젝트·자리 이름 규칙상 그대로여도 되지만 어긋난 값이 경로를 넘지 않게 한다. */
export const seg = encodeURIComponent

/** 템플릿 id(builtin/… 또는 project/…)의 문서를 읽는 API 경로. */
export function templatePath(p: string, id: string): string {
  const [kind, name = ''] = id.split(/\/(.*)/s)
  return kind === 'builtin' ? `/templates/builtin/${seg(name)}` : `/projects/${seg(p)}/templates/${seg(name)}`
}

/** 편집기 경로. at 이 있으면 그 조합으로 연다(빠진 축은 편집기가 첫 값으로 채운다). */
export function editorPath(p: string, id: string, at?: { profile: string; shot?: string | null }): string {
  const [kind, name = ''] = id.split(/\/(.*)/s)
  const base = kind === 'builtin' ? `/p/${seg(p)}/templates/builtin/${seg(name)}/edit` : `/p/${seg(p)}/templates/${seg(name)}/edit`
  if (!at) return base
  const search = new URLSearchParams({ profile: at.profile })
  if (at.shot) search.set('shot', at.shot)
  return `${base}?${search}`
}

/** 쓰는 곳을 `appstore(home, list), og` 처럼. */
export function usageText(users: { profile: string; shots: string[] | null }[]): string {
  return users.map((u) => (u.shots ? `${u.profile}(${u.shots.join(', ')})` : u.profile)).join(', ')
}
