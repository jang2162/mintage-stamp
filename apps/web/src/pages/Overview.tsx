import { Button, Card, CardBody, ConfirmDialog, EmptyState, Field, Link, List, ListItem, Stat, TextInput } from '@develma/ui'
import type { ProjectDetail } from '@mintage/core/light'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'

import { ApiRequestError, request } from '../api.ts'
import { LoadError, Loading } from '../components/feedback.tsx'
import { Panel } from '../components/Panel.tsx'
import { JobTag } from '../components/status.tsx'
import { formatTime } from '../format.ts'
import { PageHeader, pageTitle } from '../layout/PageHeader.tsx'
import { queryKeys, seg } from '../queries.ts'
import { t, type StringKey } from '../strings.ts'

const SHORTCUTS: { sub: string; label: StringKey }[] = [
  { sub: '/sources', label: 'nav.sources' },
  { sub: '/config', label: 'nav.config' },
  { sub: '/outputs', label: 'nav.outputs' },
  { sub: '/templates', label: 'nav.templates' },
  { sub: '/connect', label: 'nav.connect' },
]

/** 개요: 산출물 상태 요약, 최근 작업(실패면 이유까지), 프로젝트 화면 바로가기. */
export function Overview() {
  const p = useParams().p!
  const base = `/p/${seg(p)}`
  const detail = useQuery({
    queryKey: queryKeys.project(p),
    queryFn: () => request<ProjectDetail>('GET', `/projects/${seg(p)}`),
  })
  const summaryId = useId()
  const shortcutsId = useId()
  const [deleting, setDeleting] = useState(false)
  const d = detail.data

  return (
    <>
      <PageHeader
        project={p}
        title={p}
        actions={
          <>
            <Button color="neutral" href={`${base}/sources`}>
              {t('overview.uploadSources')}
            </Button>
            <Button href={`${base}/config`}>{t('overview.editConfig')}</Button>
          </>
        }
      />

      {detail.isPending && <Loading />}
      {detail.isError && <LoadError message={detail.error.message} busy={detail.isFetching} onRetry={() => void detail.refetch()} />}

      {d && (
        <>
          <section aria-labelledby={summaryId} className="flex flex-col gap-3">
            <h2 id={summaryId} className="sr-only">
              {t('overview.summary')}
            </h2>
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <Summary label={t('overview.done')} value={String(d.outputs.done)} />
              <Summary label={t('overview.pending')} value={String(d.outputs.pending)} tone={d.outputs.pending > 0 ? 'wait' : undefined} />
              <Summary label={t('overview.failed')} value={String(d.outputs.failed)} tone={d.outputs.failed > 0 ? 'bad' : undefined} />
              <Summary label={t('overview.configVersion')} value={`v${d.configVersion}`} />
            </div>
            <p className="m-0 text-sub text-ui-muted">{t('overview.slots', { n: d.sourceSlots, time: formatTime(d.updatedAt) })}</p>
          </section>

          <div className="flex flex-wrap gap-4">
            <Panel
              title={t('overview.recentJobs')}
              actions={<Link href={`${base}/outputs`}>{t('overview.allOutputs')}</Link>}
              className="min-w-0 flex-[2_1_520px] max-sm:basis-full"
            >
              <List wrap divider flush emptyState={<EmptyState title={t('overview.noJobs')} />}>
                {d.recentJobs.map((job, i) => (
                  <ListItem
                    key={`${job.outputId}-${i}`}
                    title={<span className="font-mono">{job.outputId}</span>}
                    action={<JobTag status={job.status} />}
                  >
                    {formatTime(job.updatedAt)}
                    {job.error && <span className="block text-ui-danger-text">{job.error}</span>}
                  </ListItem>
                ))}
              </List>
            </Panel>

            <nav aria-labelledby={shortcutsId} className="flex min-w-0 flex-[1_1_240px]">
              <Panel title={t('overview.shortcuts')} titleId={shortcutsId} className="w-full">
                <List flush>
                  {SHORTCUTS.map((s) => (
                    <ListItem key={s.sub} href={`${base}${s.sub}`} title={t(s.label)} />
                  ))}
                </List>
              </Panel>
            </nav>
          </div>

          <Panel
            title={t('overview.danger')}
            actions={
              <Button color="danger" onClick={() => setDeleting(true)}>
                {t('overview.delete')}
              </Button>
            }
          >
            <p className="m-0 text-ui-muted">{t('overview.deleteTokens')}</p>
          </Panel>
        </>
      )}
      {deleting && <DeleteProjectDialog project={p} onClose={() => setDeleting(false)} />}
    </>
  )
}

/** 이름을 그대로 입력해야 지우기가 켜진다. 서버도 본문 confirm 이 이름과 같아야 지운다. */
function DeleteProjectDialog({ project, onClose }: { project: string; onClose: () => void }) {
  const [typed, setTyped] = useState('')
  const client = useQueryClient()
  const navigate = useNavigate()

  // 확인 창은 끝나면 onOpenChange(false) 를 부른다. 그때 개요를 다시 그리면 버린 질의가 되살아나 지운 프로젝트를 다시 부른다.
  const removed = useRef(false)

  async function remove() {
    await request('DELETE', `/projects/${seg(project)}`, { body: { confirm: project } })
    removed.current = true
    navigate('/')
    // 지운 프로젝트의 상세·하위 질의는 버리고, 목록만 새로 부르게 한다.
    client.removeQueries({ queryKey: queryKeys.project(project) })
    void client.invalidateQueries({ queryKey: queryKeys.projects, exact: true })
  }

  return (
    <ConfirmDialog
      isOpen
      tone="danger"
      fallbackFocusRef={pageTitle}
      title={t('overview.delete')}
      description={
        <>
          {t('overview.deleteBody', { name: project })} {t('overview.deleteTokens')}
        </>
      }
      confirmLabel={t('overview.deleteConfirm')}
      isConfirmDisabled={typed !== project}
      onConfirm={remove}
      errorMessage={(err) => (err instanceof ApiRequestError ? err.message : t('error.network'))}
      onOpenChange={() => {
        if (!removed.current) onClose()
      }}
    >
      <Field label={t('overview.deleteType')}>
        <TextInput
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          placeholder={project}
          className="w-full"
        />
      </Field>
    </ConfirmDialog>
  )
}

function Summary({ label, value, tone }: { label: string; value: string; tone?: 'wait' | 'bad' }) {
  const color = tone === 'wait' ? 'text-ui-warn-text' : tone === 'bad' ? 'text-ui-danger-text' : undefined
  return (
    <Card>
      <CardBody>
        <Stat label={label} value={<span className={color}>{value}</span>} />
      </CardBody>
    </Card>
  )
}
