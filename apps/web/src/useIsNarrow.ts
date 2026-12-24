import { useSyncExternalStore } from 'react'

// Tailwind 의 md(48rem)보다 좁은 화면. 틀(Shell)이 메뉴를 접는 폭과 같다.
const QUERY = '(width < 48rem)'

const subscribe = (onChange: () => void) => {
  const query = window.matchMedia(QUERY)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

/** 메뉴를 서랍으로 접을 만큼 좁은가. */
export function useIsNarrow(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia(QUERY).matches)
}
