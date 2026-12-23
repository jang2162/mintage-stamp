import { Alert, Button, Spinner } from '@develma/ui'
import type { ReactNode } from 'react'

import { t } from '../strings.ts'

/** 화면이나 그 한 부분을 불러오는 중. */
export function Loading() {
  return (
    <p className="m-0 flex items-center gap-2 text-ui-muted">
      <Spinner decorative />
      {t('page.loading')}
    </p>
  )
}

/** 화면이나 그 한 부분을 불러오지 못했다. */
export function LoadError({ message, busy, onRetry }: { message: string; busy?: boolean; onRetry: () => void }) {
  return (
    <Alert
      color="danger"
      live="assertive"
      action={
        <Button size="sm" color="neutral" loading={busy} onClick={onRetry}>
          {t('config.retry')}
        </Button>
      }
    >
      {message}
    </Alert>
  )
}

/** 입력 칸 아래의 오류. Field 는 오류를 소리 내어 알리지 않으므로, 눌러 본 뒤에 나타나는 오류는 이것으로 감싼다. */
export function FieldError({ children }: { children: ReactNode }) {
  return <span role="alert">{children}</span>
}

/** 한 칸에 붙는 문제가 여럿일 때. */
export function Issues({ id, messages }: { id?: string; messages: string[] }) {
  return (
    <span id={id} className="flex flex-col gap-0.5 text-sub text-ui-danger-text">
      {messages.map((m, i) => (
        <span key={i}>{m}</span>
      ))}
    </span>
  )
}

/** 어느 칸에도 붙지 못한 서버의 검증 이슈: 경로와 까닭. */
export function IssueList({ issues }: { issues: { path: string; message: string }[] }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-0.5 p-0 text-sub">
      {issues.map((i, n) => (
        <li key={n} className="wrap-anywhere">
          <span className="font-mono">{i.path || '/'}</span> — {i.message}
        </li>
      ))}
    </ul>
  )
}
