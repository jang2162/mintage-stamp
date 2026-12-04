import { createContext, useContext, useEffect, useRef } from 'react'

/**
 * 칸을 떠날 때 반영하는 입력 중 아직 반영하지 않은 것들. 저장·조합 바꾸기·떠나기는 먼저 flush 로 반영한다.
 * 실제 브라우저는 꺼진 버튼의 클릭을 버리므로, 반영 전에는 dirty 가 아니어서 꺼져 있던 저장의 첫 클릭이 사라졌다 —
 * 그래서 편집기는 pending 이 있으면 저장을 켜 둔다.
 */
export type PendingEdits = {
  register: (commit: () => void) => () => void
  flush: () => void
  has: () => boolean
  subscribe: (listener: () => void) => () => void
}

export function createPendingEdits(): PendingEdits {
  const commits = new Set<() => void>()
  const listeners = new Set<() => void>()
  const notify = () => listeners.forEach((l) => l())
  return {
    register(commit) {
      commits.add(commit)
      notify()
      return () => {
        if (commits.delete(commit)) notify()
      }
    },
    flush() {
      // 반영한 칸은 바로 뺀다 — 다시 그려지기 전에 flush 가 또 불려도 같은 값을 두 번 반영하지 않게.
      for (const commit of commits) {
        commits.delete(commit)
        commit()
      }
      notify()
    },
    has: () => commits.size > 0,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

export const PendingEditsContext = createContext<PendingEdits | null>(null)

/** active 인 동안 commit 을 등록한다. commit 은 늘 최신 것을 부른다. */
export function usePendingEdit(active: boolean, commit: () => void) {
  const pending = useContext(PendingEditsContext)
  const latest = useRef(commit)
  latest.current = commit
  useEffect(() => {
    if (!active || !pending) return
    return pending.register(() => latest.current())
  }, [active, pending])
}
