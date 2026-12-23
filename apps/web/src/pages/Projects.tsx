import { Button, Card, CardBody, EmptyState, Field, Grid, SearchInput, TextInput } from '@develma/ui'
import { PROJECT_PATTERN, type ProjectSummary } from '@mintage/core/light'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useNavigate } from 'react-router'

import { ApiRequestError, request } from '../api.ts'
import { FieldError, LoadError, Loading } from '../components/feedback.tsx'
import { FormDialog } from '../components/FormDialog.tsx'
import { OutputsTag } from '../components/status.tsx'
import { formatTime } from '../format.ts'
import { PageHeader } from '../layout/PageHeader.tsx'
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
      <PageHeader
        title={t('nav.projects')}
        actions={
          <>
            <SearchInput
              aria-label={t('projects.search')}
              placeholder={t('projects.search')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onClear={() => setQuery('')}
              className="w-full sm:w-60"
            />
            <Button onClick={() => setCreating(true)}>{t('projects.new')}</Button>
          </>
        }
      >
        <p className="m-0 text-ui-muted">{t('projects.intro')}</p>
      </PageHeader>

      {projects.isPending && <Loading />}
      {projects.isError && (
        <LoadError message={projects.error.message} busy={projects.isFetching} onRetry={() => void projects.refetch()} />
      )}
      {projects.data?.length === 0 && <EmptyState title={t('projects.empty')} />}
      {projects.data && projects.data.length > 0 && shown.length === 0 && <EmptyState title={t('projects.noMatch', { q })} />}

      {shown.length > 0 && (
        <Grid as="ul" minColWidth="lg" className="m-0 list-none p-0">
          {shown.map((p) => (
            <li key={p.name}>
              <ProjectCard project={p} />
            </li>
          ))}
        </Grid>
      )}

      {creating && <CreateProject existing={projects.data ?? []} onClose={() => setCreating(false)} />}
    </>
  )
}

function ProjectCard({ project: p }: { project: ProjectSummary }) {
  const total = p.outputs.done + p.outputs.pending + p.outputs.failed
  return (
    <Card href={`/p/${seg(p.name)}`} className="h-full">
      <CardBody className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate font-mono font-medium">{p.name}</span>
          <OutputsTag outputs={p.outputs} />
        </div>
        <div className="flex justify-between gap-2 text-sub text-ui-muted">
          <span>{t('projects.outputs', { done: p.outputs.done, total })}</span>
          <span>{t('projects.config', { v: p.configVersion })}</span>
        </div>
        <div className="flex flex-wrap justify-between gap-2 text-sub text-ui-muted">
          <span>{t('projects.slots', { n: p.sourceSlots })}</span>
          <span>{t('projects.updated', { time: formatTime(p.updatedAt) })}</span>
        </div>
      </CardBody>
    </Card>
  )
}

/** 이름을 PROJECT_PATTERN 으로 먼저 걸러 PUT 한다. PUT 은 이미 있으면 아무것도 안 하므로 목록에 있는 이름도 막는다. */
function CreateProject({ existing, onClose }: { existing: ProjectSummary[]; onClose: () => void }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [invalid, setInvalid] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit() {
    const slug = name.trim()
    setError(null)
    if (!PROJECT_PATTERN.test(slug)) return setInvalid(t('projects.nameInvalid'))
    if (existing.some((p) => p.name === slug)) return setInvalid(t('projects.nameTaken', { name: slug }))
    setInvalid(null)
    setBusy(true)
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
    <FormDialog
      title={t('projects.new')}
      submitLabel={t('projects.create')}
      busy={busy}
      error={error}
      onSubmit={() => void submit()}
      onClose={onClose}
    >
      <Field
        label={t('projects.name')}
        description={t('projects.nameHint')}
        isInvalid={invalid !== null}
        errorMessage={invalid && <FieldError>{invalid}</FieldError>}
      >
        <TextInput
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          placeholder="tote-notes"
          className="w-full"
        />
      </Field>
    </FormDialog>
  )
}
