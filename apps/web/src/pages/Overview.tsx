import { Button, ConfirmDialog, EmptyState, Field, Link, List, ListItem, TextInput } from '@develma/ui'
import type { ProjectDetail } from '@mintage/core/light'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Fragment, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'

import { ApiRequestError, request } from '../api.ts'
import { LoadError, Loading } from '../components/feedback.tsx'
import { Panel } from '../components/Panel.tsx'
import { JobTag } from '../components/status.tsx'
import { formatTime } from '../format.ts'
import { PageHeader, pageTitle } from '../layout/PageHeader.tsx'
import { queryKeys, seg } from '../queries.ts'
import { t } from '../strings.ts'

/** 개요: 볼 것이 있는 산출물 수, 최근 작업(실패면 이유까지), 프로젝트 삭제. */
export function Overview() {
  const p = useParams().p!
  const base = `/p/${seg(p)}`
  const detail = useQuery({
    queryKey: queryKeys.project(p),
    queryFn: () => request<ProjectDetail>('GET', `/projects/${seg(p)}`),
  })
  const [deleting, setDeleting] = useState(false)
  const d = detail.data

  return (
    <>
      <PageHeader
        project={p}
        title={p}
        actions={
          // 불러오지 못한 프로젝트로는 보내지 않는다.
          !detail.isLoadingError && (
            <>
              <Button color="neutral" href={`${base}/sources`}>
                {t('overview.uploadSources')}
              </Button>
              <Button href={`${base}/config`}>{t('overview.editConfig')}</Button>
            </>
          )
        }
      >
        {d && <Summary detail={d} outputsPath={`${base}/outputs`} />}
      </PageHeader>

      {detail.isPending && <Loading />}
      {detail.isError && <LoadError message={detail.error.message} busy={detail.isFetching} onRetry={() => void detail.refetch()} />}

      {d && (
        <>
          <Panel title={t('overview.recentJobs')} actions={<Link href={`${base}/outputs`}>{t('overview.allOutputs')}</Link>}>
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

          <Panel
            title={t('overview.danger')}
            actions={
              <Button color="danger" onClick={() => setDeleting(true)}>
                {t('overview.delete')}
              </Button>
            }
          />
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
      title={t('overview.deleteTitle', { name: project })}
      description={t('overview.deleteBody')}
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

/** 제목 아래 한 줄. 실패와 생성 중은 있을 때만 앞에 적고 산출물 화면으로 잇는다. */
function Summary({ detail: d, outputsPath }: { detail: ProjectDetail; outputsPath: string }) {
  const { done, pending, failed } = d.outputs
  const alerts = [
    { n: failed, label: t('overview.failed', { n: failed }), color: 'text-ui-danger-text' },
    { n: pending, label: t('overview.pending', { n: pending }), color: 'text-ui-warn-text' },
  ].filter((a) => a.n > 0)
  return (
    <p className="m-0 text-ui-muted">
      {alerts.map((a) => (
        <Fragment key={a.label}>
          <Link href={outputsPath} className={a.color}>
            {a.label}
          </Link>
          {' · '}
        </Fragment>
      ))}
      {t('overview.facts', { n: done + pending + failed, v: d.configVersion, time: formatTime(d.updatedAt) })}
    </p>
  )
}
