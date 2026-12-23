import { Badge } from '@develma/ui'
import type { ReactNode } from 'react'

export type Tone = 'ok' | 'wait' | 'bad' | 'none'

const COLOR = { ok: 'success', wait: 'warn', bad: 'danger', none: 'default' } as const

/** 상태 배지. 글자가 상태를 말하고 색은 거든다. */
export function Tag({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <Badge color={COLOR[tone]}>{children}</Badge>
}
