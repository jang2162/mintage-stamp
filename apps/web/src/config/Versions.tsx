import { Button, ConfirmDialog, Heading } from '@develma/ui'
import type { ConfigSaveResponse, ConfigVersionInfo } from '@mintage/core/light'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { ApiRequestError, request, requestList } from '../api.ts'
import { LoadError, Loading } from '../components/feedback.tsx'
import { formatTime } from '../format.ts'
import { queryKeys, seg } from '../queries.ts'
import { t } from '../strings.ts'

/**
 * 저장된 판 이력과 되돌리기. 되돌리기는 옛 판의 내용으로 새 판을 만들고, ifMatch 는 화면이 아는 현재 판이다 —
 * 그사이 다른 곳에서 저장됐으면 서버가 412 로 거절한다.
 */
export function Versions(props: {
  project: string
  current: number
  currentEtag: string
  /** 저장하지 않은 변경이 있으면 되돌리기를 막는다(되돌리면 그 변경이 말없이 사라진다). */
  blocked: boolean
  onReverted: (result: ConfigSaveResponse, from: number) => void
}) {
  const { project, current, currentEtag, blocked, onReverted } = props
  const [target, setTarget] = useState<number | null>(null)
  const versions = useQuery({
    queryKey: queryKeys.configVersions(project),
    queryFn: () => requestList<ConfigVersionInfo>(`/projects/${seg(project)}/config/versions`),
  })

  return (
    <div className="flex flex-col gap-2.5">
      <Heading level={2} size="title">
        {t('config.history')}
      </Heading>
      {blocked && (versions.data?.length ?? 0) > 1 && <p className="m-0 text-sub text-ui-muted">{t('config.revertDirty')}</p>}
      {versions.isPending && <Loading />}
      {versions.isError && (
        <LoadError message={versions.error.message} busy={versions.isFetching} onRetry={() => void versions.refetch()} />
      )}
      {versions.data?.length === 0 && <p className="m-0 text-ui-muted">{t('config.noHistory')}</p>}
      {versions.data && versions.data.length > 0 && (
        <ol aria-label={t('config.history')} className="m-0 flex list-none flex-col gap-3 p-0 text-sub">
          {versions.data.map((v) => (
            <li key={v.version} className="flex flex-wrap items-center justify-between gap-2">
              <span className={`font-mono ${v.version === current ? '' : 'text-ui-muted'}`}>v{v.version}</span>
              <span className="flex flex-wrap items-center gap-2">
                <span className="text-ui-muted">
                  {formatTime(v.createdAt)} · {v.tokenName ?? t('config.adminToken')}
                </span>
                {v.version !== current && (
                  <Button
                    size="sm"
                    color="neutral"
                    disabled={blocked}
                    aria-label={t('config.revertLabel', { v: v.version })}
                    onClick={() => setTarget(v.version)}
                  >
                    {t('config.revert')}
                  </Button>
                )}
              </span>
            </li>
          ))}
        </ol>
      )}
      {target !== null && (
        <RevertDialog
          project={project}
          version={target}
          ifMatch={currentEtag}
          onClose={() => setTarget(null)}
          onReverted={(result) => onReverted(result, target)}
        />
      )}
    </div>
  )
}

function RevertDialog(props: {
  project: string
  version: number
  ifMatch: string
  onClose: () => void
  onReverted: (result: ConfigSaveResponse) => void
}) {
  const { project, version, ifMatch, onClose, onReverted } = props
  return (
    <ConfirmDialog
      isOpen
      title={t('config.revertTitle', { v: version })}
      description={t('config.revertBody')}
      confirmLabel={t('config.revertConfirm')}
      onConfirm={async () => {
        onReverted(await request<ConfigSaveResponse>('POST', `/projects/${seg(project)}/config/revert`, { body: { version, ifMatch } }))
      }}
      errorMessage={(err) => (err instanceof ApiRequestError ? err.message : t('error.network'))}
      onOpenChange={onClose}
    />
  )
}
