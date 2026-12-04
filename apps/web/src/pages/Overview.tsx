import type { ProjectDetail } from '@mintage/core/light'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'

import { ApiRequestError, request } from '../api.ts'
import { Dialog } from '../components/Dialog.tsx'
import { JobTag } from '../components/status.tsx'
import { formatTime } from '../format.ts'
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
  const jobsId = useId()
  const shortcutsId = useId()
  const dangerId = useId()
  const [deleting, setDeleting] = useState(false)
  const d = detail.data

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="text-[13px] text-muted">
            <Link to="/">{t('overview.breadcrumb')}</Link> / <span className="font-mono">{p}</span>
          </div>
          <h1 className="mt-1.5 mb-0 truncate font-mono text-[26px] font-semibold">{p}</h1>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Link to={`${base}/sources`} className="btn">
            {t('overview.uploadSources')}
          </Link>
          <Link to={`${base}/config`} className="btn btn-primary">
            {t('overview.editConfig')}
          </Link>
        </div>
      </header>

      {detail.isPending && <p className="m-0 text-muted">{t('page.loading')}</p>}
      {detail.isError && (
        <p role="alert" className="m-0 text-danger">
          {detail.error.message}
        </p>
      )}

      {d && (
        <>
          <section aria-labelledby={summaryId} className="flex flex-col gap-3">
            <h2 id={summaryId} className="sr-only">
              {t('overview.summary')}
            </h2>
            <dl className="m-0 grid grid-cols-2 gap-4 lg:grid-cols-4">
              <Stat label={t('overview.done')} value={String(d.outputs.done)} />
              <Stat label={t('overview.pending')} value={String(d.outputs.pending)} tone={d.outputs.pending > 0 ? 'text-wait' : ''} />
              <Stat label={t('overview.failed')} value={String(d.outputs.failed)} tone={d.outputs.failed > 0 ? 'text-danger' : ''} />
              <Stat label={t('overview.configVersion')} value={`v${d.configVersion}`} mono />
            </dl>
            <p className="m-0 text-[13px] text-muted">{t('overview.slots', { n: d.sourceSlots, time: formatTime(d.updatedAt) })}</p>
          </section>

          <div className="flex flex-wrap gap-4">
            <section aria-labelledby={jobsId} className="card box-border flex min-w-0 flex-[2_1_520px] flex-col gap-3.5 p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 id={jobsId} className="m-0 text-base">
                  {t('overview.recentJobs')}
                </h2>
                <Link to={`${base}/outputs`} className="text-[13px]">
                  {t('overview.allOutputs')}
                </Link>
              </div>
              {d.recentJobs.length === 0 ? (
                <p className="m-0 text-muted">{t('overview.noJobs')}</p>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-3 p-0 text-[13px]">
                  {d.recentJobs.map((job, i) => (
                    <li key={`${job.outputId}-${i}`} className="flex flex-wrap items-start gap-x-4 gap-y-1">
                      <span className="w-[150px] shrink-0 font-mono text-muted">{formatTime(job.updatedAt)}</span>
                      <span className="flex min-w-0 flex-1 flex-col gap-1">
                        <span className="font-mono break-all">{job.outputId}</span>
                        {job.error && <span className="text-danger">{job.error}</span>}
                      </span>
                      <JobTag status={job.status} />
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <nav aria-labelledby={shortcutsId} className="card box-border flex min-w-0 flex-[1_1_240px] flex-col gap-1 p-5">
              <h2 id={shortcutsId} className="mt-0 mb-2 text-base">
                {t('overview.shortcuts')}
              </h2>
              {SHORTCUTS.map((s) => (
                <Link key={s.sub} to={`${base}${s.sub}`} className="nav-link">
                  {t(s.label)}
                </Link>
              ))}
            </nav>
          </div>

          <section aria-labelledby={dangerId} className="card box-border flex flex-wrap items-center justify-between gap-3 p-5">
            <div className="flex min-w-0 flex-col gap-1">
              <h2 id={dangerId} className="m-0 text-base">
                {t('overview.danger')}
              </h2>
              <p className="m-0 text-[13px] text-muted">{t('overview.deleteTokens')}</p>
            </div>
            <button type="button" className="btn btn-danger" onClick={() => setDeleting(true)}>
              {t('overview.delete')}
            </button>
          </section>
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
  const remove = useMutation({
    mutationFn: () => request('DELETE', `/projects/${seg(project)}`, { body: { confirm: project } }),
    onSuccess: () => {
      navigate('/')
      // 지운 프로젝트의 상세·하위 질의는 버리고, 목록만 새로 부르게 한다.
      client.removeQueries({ queryKey: queryKeys.project(project) })
      void client.invalidateQueries({ queryKey: queryKeys.projects, exact: true })
    },
  })
  return (
    <Dialog title={t('overview.delete')} onClose={onClose}>
      <p className="m-0 leading-relaxed text-soft">{t('overview.deleteBody', { name: project })}</p>
      <p className="m-0 leading-relaxed text-soft">{t('overview.deleteTokens')}</p>
      <label className="flex flex-col gap-1.5 text-[13px] text-soft">
        {t('overview.deleteType')}
        <input
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          placeholder={project}
          className="field font-mono"
        />
      </label>
      {remove.isError && (
        <p role="alert" className="m-0 rounded-lg bg-danger-bg px-3 py-2 text-danger">
          {remove.error instanceof ApiRequestError ? remove.error.message : t('error.network')}
        </p>
      )}
      <div className="flex justify-end gap-2.5">
        <button type="button" className="btn" onClick={onClose}>
          {t('common.cancel')}
        </button>
        <button type="button" className="btn btn-danger" disabled={typed !== project || remove.isPending} onClick={() => remove.mutate()}>
          {remove.isPending ? t('overview.deleting') : t('overview.deleteConfirm')}
        </button>
      </div>
    </Dialog>
  )
}

function Stat({ label, value, tone = '', mono = false }: { label: string; value: string; tone?: string; mono?: boolean }) {
  return (
    <div className="card p-[18px]">
      <dt className="text-[13px] text-muted">{label}</dt>
      <dd className={`m-0 mt-1.5 text-[30px] ${mono ? 'font-mono font-semibold' : 'font-bold'} ${tone}`}>{value}</dd>
    </div>
  )
}
