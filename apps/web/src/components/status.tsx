import { SystemIcon, type SYSTEM_ICON } from '@develma/ui'
import type { OutputStatus, ProjectSummary } from '@mintage/core/light'

import { t, type StringKey } from '../strings.ts'
import { Tag, type Tone } from './Tag.tsx'

/** 프로젝트 산출물 수를 배지 하나로: 실패가 있으면 실패, 아니면 생성 중, 아니면 최신. */
export function OutputsTag({ outputs }: { outputs: ProjectSummary['outputs'] }) {
  if (outputs.failed > 0) return <Tag tone="bad">{t('status.failed', { n: outputs.failed })}</Tag>
  if (outputs.pending > 0) return <Tag tone="wait">{t('status.pending', { n: outputs.pending })}</Tag>
  if (outputs.done === 0) return <Tag tone="none">{t('status.noOutputs')}</Tag>
  return <Tag tone="ok">{t('status.upToDate')}</Tag>
}

const JOB: Record<string, { label: StringKey; tone: Tone }> = {
  queued: { label: 'job.queued', tone: 'wait' },
  running: { label: 'job.running', tone: 'wait' },
  done: { label: 'job.done', tone: 'ok' },
  failed: { label: 'job.failed', tone: 'bad' },
  superseded: { label: 'job.superseded', tone: 'none' },
}

/** 작업 상태 배지. 모르는 상태는 서버 값을 그대로 보인다. */
export function JobTag({ status }: { status: string }) {
  const job = JOB[status]
  return job ? <Tag tone={job.tone}>{t(job.label)}</Tag> : <Tag tone="none">{status}</Tag>
}

const OUTPUT: Record<OutputStatus, { label: StringKey; tone: Tone; icon: SYSTEM_ICON }> = {
  done: { label: 'job.done', tone: 'ok', icon: 'check' },
  pending: { label: 'job.running', tone: 'wait', icon: 'loader' },
  failed: { label: 'job.failed', tone: 'bad', icon: 'close' },
}

/** 산출물 상태 배지. 아이콘은 꾸밈이고 상태는 글자가 말한다. */
export function OutputTag({ status }: { status: OutputStatus }) {
  const s = OUTPUT[status]
  return (
    <Tag tone={s.tone}>
      <SystemIcon name={s.icon} size="control-sm" />
      <span>{t(s.label)}</span>
    </Tag>
  )
}
