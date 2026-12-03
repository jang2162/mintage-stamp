import { PROJECT_PATTERN, type ProjectSummary } from '@mintage/core/light'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'

import { ApiRequestError, request } from '../api.ts'
import { Dialog } from '../components/Dialog.tsx'
import { OutputsTag } from '../components/status.tsx'
import { formatTime } from '../format.ts'
import { queryKeys, seg } from '../queries.ts'
import { t } from '../strings.ts'

/** 프로젝트 목록: 카드마다 산출물 상태·설정 판·마지막 변경. 「새 프로젝트」로 만든다. */
export function Projects() {
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)
  const projects = useQuery({
    queryKey: queryKeys.projects,
    queryFn: () => request<ProjectSummary[]>('GET', '/projects'),
  })
  const q = query.trim()
  const shown = projects.data?.filter((p) => p.name.includes(q)) ?? []

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="m-0 text-[26px] font-bold">{t('nav.projects')}</h1>
          <p className="mt-1.5 mb-0 text-muted">{t('projects.intro')}</p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <input
            type="search"
            aria-label={t('projects.search')}
            placeholder={t('projects.search')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="field w-full sm:w-[220px]"
          />
          <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
            {t('projects.new')}
          </button>
        </div>
      </header>

      {projects.isPending && <p className="m-0 text-muted">{t('page.loading')}</p>}
      {projects.isError && (
        <p role="alert" className="m-0 text-danger">
          {projects.error.message}
        </p>
      )}
      {projects.data?.length === 0 && <p className="m-0 text-muted">{t('projects.empty')}</p>}
      {projects.data && projects.data.length > 0 && shown.length === 0 && <p className="m-0 text-muted">{t('projects.noMatch', { q })}</p>}

      {shown.length > 0 && (
        <ul className="m-0 grid list-none grid-cols-1 gap-4 p-0 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((p) => (
            <li key={p.name}>
              <ProjectCard project={p} />
            </li>
          ))}
        </ul>
      )}

      {creating && <CreateProject existing={projects.data ?? []} onClose={() => setCreating(false)} />}
    </>
  )
}

function ProjectCard({ project: p }: { project: ProjectSummary }) {
  const total = p.outputs.done + p.outputs.pending + p.outputs.failed
  return (
    <Link to={`/p/${seg(p.name)}`} className="card box-border flex h-full flex-col gap-3.5 p-5 text-fg hover:border-line-strong">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate font-mono text-base font-medium">{p.name}</span>
        <OutputsTag outputs={p.outputs} />
      </div>
      <div className="flex justify-between gap-2 text-[13px] text-muted">
        <span>{t('projects.outputs', { done: p.outputs.done, total })}</span>
        <span className="font-mono">{t('projects.config', { v: p.configVersion })}</span>
      </div>
      <div className="flex flex-wrap justify-between gap-2 text-[13px] text-muted">
        <span>{t('projects.slots', { n: p.sourceSlots })}</span>
        <span>{t('projects.updated', { time: formatTime(p.updatedAt) })}</span>
      </div>
    </Link>
  )
}

/** 이름을 PROJECT_PATTERN 으로 먼저 걸러 PUT 한다. PUT 은 이미 있으면 아무것도 안 하므로 목록에 있는 이름도 막는다. */
function CreateProject({ existing, onClose }: { existing: ProjectSummary[]; onClose: () => void }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const slug = name.trim()
    if (!PROJECT_PATTERN.test(slug)) return setError(t('projects.nameInvalid'))
    if (existing.some((p) => p.name === slug)) return setError(t('projects.nameTaken', { name: slug }))
    setBusy(true)
    setError(null)
    try {
      await request('PUT', `/projects/${seg(slug)}`)
      await queryClient.invalidateQueries({ queryKey: queryKeys.projects })
      navigate(`/p/${seg(slug)}`)
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : t('error.network'))
      setBusy(false)
    }
  }

  return (
    <Dialog title={t('projects.new')} onClose={onClose}>
      <form className="flex flex-col gap-4" noValidate onSubmit={(e) => void submit(e)}>
        <label className="flex flex-col gap-1.5 text-[13px] text-soft">
          {t('projects.name')}
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            placeholder="tote-notes"
            aria-describedby="new-project-hint"
            aria-invalid={error !== null}
            className="field font-mono"
          />
        </label>
        <p id="new-project-hint" className="m-0 text-xs leading-relaxed text-muted">
          {t('projects.nameHint')}
        </p>
        {error && (
          <p role="alert" className="m-0 rounded-lg bg-danger-bg px-3 py-2 text-danger">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2.5">
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? t('projects.creating') : t('projects.create')}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
