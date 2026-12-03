// 화면 문구는 모두 여기 둔다. 영어를 더할 때는 같은 키로 사전 한 벌을 더 만들고 t 가 고르게 한다.
const ko = {
  'app.name': 'mintage-stamp',

  'nav.label': '주 메뉴',
  'nav.projects': '프로젝트',
  'nav.presets': '프리셋',
  'nav.tokens': '토큰',
  'nav.overview': '개요',
  'nav.sources': '원본',
  'nav.config': '설정 · 프로필',
  'nav.outputs': '산출물',
  'nav.templates': '템플릿',
  'nav.connect': '레포 연결',
  'nav.logout': '로그아웃',

  'login.title': '관리자 로그인',
  'login.introBefore': '서버를 띄울 때 정한 관리 토큰(',
  'login.introAfter': ')으로 들어와요. 브라우저에는 세션 쿠키만 남고 토큰은 저장하지 않아요.',
  'login.token': '관리 토큰',
  'login.remember': '이 브라우저에서 30일 동안 로그인 유지',
  'login.submit': '로그인',
  'login.submitting': '로그인 중…',
  'login.llmsBefore': '에이전트는 이 서비스의 사용법을 ',
  'login.llmsAfter': ' 에서 읽어요.',

  'page.loading': '불러오는 중…',
  'page.placeholder': '{page} 화면은 아직 준비 중이에요.',
  'page.notFound': '없는 화면이에요.',
  'page.toProjects': '프로젝트 목록으로',

  'error.network': '서버에 닿지 못했어요. 연결을 확인해 주세요.',
} as const

export type StringKey = keyof typeof ko

/** 사전에서 문구를 꺼내 `{name}` 자리를 vars 로 채운다. vars 에 없는 자리는 그대로 둔다. */
export function t(key: StringKey, vars?: Record<string, string | number>): string {
  const text: string = ko[key]
  if (!vars) return text
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole))
}
