import { useSyncExternalStore } from 'react'

// Tailwind 의 md(48rem)보다 좁은 화면. 틀(Shell)이 메뉴를 접는 폭과 같다.
const QUERY = '(width < 48rem)'

const subscribe = (onChange: () => void) => {
  const query = window.matchMedia(QUERY)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

/** 표를 목록으로 바꿔 보일 만큼 좁은가. CSS 로 감추면 같은 단추가 두 벌 생겨, 하나만 그리려고 스크립트로 잰다. */
export function useIsNarrow(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia(QUERY).matches)
}
