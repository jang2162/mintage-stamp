/**
 * TanStack Query 의 키. 프로젝트 안의 것은 모두 ['projects', p, …] 아래에 둬서
 * 쓰기 뒤에 ['projects'] 하나만 무효로 하면 목록·개요·원본이 함께 새로 불린다.
 */
export const queryKeys = {
  projects: ['projects'] as const,
  presets: ['presets'] as const,
  project: (p: string) => ['projects', p] as const,
  sources: (p: string) => ['projects', p, 'sources'] as const,
  sourceVersions: (p: string, slot: string) => ['projects', p, 'sources', slot, 'versions'] as const,
  /** 템플릿 문서. 내장(builtin/…)은 프로젝트와 무관하지만 키를 하나로 두려고 프로젝트 아래에 둔다. */
  templateDoc: (p: string, id: string) => ['projects', p, 'templates', id] as const,
  /** 값은 ConfigResponse(본문만, ETag 없음)다. 설정 화면이 ETag 와 함께 쓰려면 다른 키를 쓴다. */
  config: (p: string) => ['projects', p, 'config'] as const,
}

/** URL 경로 한 칸에 넣을 값. 프로젝트·자리 이름 규칙상 그대로여도 되지만 어긋난 값이 경로를 넘지 않게 한다. */
export const seg = encodeURIComponent
