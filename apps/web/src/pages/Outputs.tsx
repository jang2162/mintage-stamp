import { Card, CardBody, EmptyState, Grid, Heading, Link } from '@develma/ui'
import { groupOutputsByProfile, type OutputFile, type OutputInfo } from '@mintage/core/light'
import { useQuery } from '@tanstack/react-query'
import { useId, type ReactNode } from 'react'
import { useParams } from 'react-router'

import { apiUrl, request } from '../api.ts'
import { LoadError, Loading } from '../components/feedback.tsx'
import { OutputTag } from '../components/status.tsx'
import { Tag } from '../components/Tag.tsx'
import { formatSize, formatTime } from '../format.ts'
import { PageHeader } from '../layout/PageHeader.tsx'
import { queryKeys, seg } from '../queries.ts'
import { t } from '../strings.ts'

/** 생성 중인 산출물이 있을 때 다시 불러오는 간격. 서버 푸시 없이 폴링한다. */
const POLL_MS = 2000

/** 산출물 파일 하나의 주소. 세션 쿠키로 인증되므로 img·a 에 그대로 쓴다. id 의 / 는 인코딩해야 한다. */
export function outputFileUrl(project: string, output: OutputInfo, file: OutputFile): string {
  return apiUrl(`/projects/${seg(project)}/outputs/${seg(output.id)}/files?name=${seg(file.name)}`)
}

/** 미리보기로 쓸 파일: 그 산출물의 첫 이미지 파일. 없으면 undefined. */
export function previewFile(output: OutputInfo): OutputFile | undefined {
  return output.files.find((f) => f.contentType.startsWith('image/'))
}

export function useOutputs(project: string, poll = false) {
  return useQuery({
    queryKey: queryKeys.outputs(project),
    queryFn: () => request<OutputInfo[]>('GET', `/projects/${seg(project)}/outputs`),
    refetchInterval: poll ? (query) => (query.state.data?.some((o) => o.status === 'pending') ? POLL_MS : false) : false,
  })
}

/** 산출물: 프로필별 묶음, 미리보기, 상태와 실패 이유, 파일 내려받기. 생성 중인 것이 있으면 저절로 다시 불러온다. */
export function Outputs() {
  const p = useParams().p!
  const outputs = useOutputs(p, true)
  const list = outputs.data
  const count = (status: OutputInfo['status']) => list?.filter((o) => o.status === status).length ?? 0
  const polling = count('pending') > 0

  return (
    <>
      <PageHeader project={p} title={t('nav.outputs')}>
        {list && (
          <p className="m-0 text-ui-muted">
            {t('outputs.summary', { done: count('done'), pending: count('pending'), failed: count('failed') })}
          </p>
        )}
        <p aria-live="polite" className="m-0 text-sub text-ui-warn-text">
          {polling && t('outputs.polling')}
        </p>
      </PageHeader>

      {outputs.isPending && <Loading />}
      {outputs.isError && <LoadError message={outputs.error.message} busy={outputs.isFetching} onRetry={() => void outputs.refetch()} />}
      {list && list.length === 0 && <EmptyState title={t('outputs.empty')} />}
      {list &&
        [...groupOutputsByProfile(list)].map(([profile, rows]) => <ProfileGroup key={profile} project={p} profile={profile} rows={rows} />)}
    </>
  )
}

function ProfileGroup({ project, profile, rows }: { project: string; profile: string; rows: OutputInfo[] }) {
  const headingId = useId()
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <Heading level={2} size="title" id={headingId} className="font-mono">
          {profile}
        </Heading>
        <span className="text-sub text-ui-muted">{t('outputs.count', { n: rows.length })}</span>
        <Link size="sm" href={`/p/${seg(project)}/config`}>
          {t('outputs.openProfile')}
        </Link>
      </div>
      <Grid minColWidth="md">
        {rows.map((o) => (
          <OutputCard key={o.id} project={project} output={o} />
        ))}
      </Grid>
    </section>
  )
}

function OutputCard({ project, output }: { project: string; output: OutputInfo }) {
  const preview = previewFile(output)
  return (
    <article className="min-w-0">
      <Card className="h-full">
        <CardBody className="flex flex-col gap-2.5">
          <Preview>
            {preview ? (
              <img src={outputFileUrl(project, output, preview)} alt={output.id} className="h-full w-full object-contain" />
            ) : (
              <span>{t('outputs.notYet')}</span>
            )}
          </Preview>
          <span className="font-mono wrap-anywhere">{output.id}</span>
          <div className="flex flex-wrap items-center gap-2">
            <OutputTag status={output.status} />
            {output.bundle && <Tag tone="none">{t('outputs.bundle')}</Tag>}
            {output.status !== 'done' && preview && <span className="text-sub text-ui-muted">{t('outputs.oldResult')}</span>}
          </div>
          {output.status === 'failed' && output.error && <p className="m-0 text-sub text-ui-danger-text">{output.error}</p>}
          {output.files.length > 0 && (
            <ul aria-label={t('outputs.files')} className="m-0 flex list-none flex-col gap-1 p-0 text-sub">
              {output.files.map((f) => (
                <li key={f.name} className="min-w-0">
                  <Link
                    href={outputFileUrl(project, output, f)}
                    download={f.name}
                    underline="hover"
                    aria-label={t('outputs.download', { name: f.name, size: formatSize(f.size) })}
                    className="font-mono wrap-anywhere"
                  >
                    {f.name}
                  </Link>{' '}
                  <span className="text-ui-muted">· {formatSize(f.size)}</span>
                </li>
              ))}
            </ul>
          )}
          <span className="text-sub text-ui-muted">{formatTime(output.updatedAt)}</span>
        </CardBody>
      </Card>
    </article>
  )
}

/** 산출물 그림이 놓이는 4:3 자리. 템플릿 화면도 쓴다. */
export function Preview({ children }: { children: ReactNode }) {
  return (
    <div className="flex aspect-[4/3] items-center justify-center overflow-hidden rounded-ui border border-ui-border bg-ui-bg text-sub text-ui-muted">
      {children}
    </div>
  )
}
