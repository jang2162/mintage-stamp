import { Field } from '@develma/ui'
import type { ReactNode } from 'react'

import { Issues } from './feedback.tsx'

/** 라벨·입력·도움말과 서버가 알린 이슈를 한 칸으로. 한 칸의 이슈가 여럿일 수 있다. */
export function IssueField(props: { label: string; issues: string[]; hint?: string; className?: string; children: ReactNode }) {
  const { label, issues, hint, className = '', children } = props
  return (
    <Field
      label={label}
      description={hint}
      isInvalid={issues.length > 0}
      errorMessage={issues.length > 0 && <Issues messages={issues} />}
      className={`min-w-0 ${className}`}
    >
      {children}
    </Field>
  )
}
