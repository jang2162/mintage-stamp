import type { ReactNode } from 'react'

export type Tone = 'ok' | 'wait' | 'bad' | 'none'

/** 상태 배지. 글자가 상태를 말하고 색은 거든다. */
export function Tag({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`tag tag-${tone}`}>{children}</span>
}
