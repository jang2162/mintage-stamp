import type { ConfigSaveResponse, ConfigVersionInfo } from '@mintage/core/light'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { ApiRequestError, request } from '../api.ts'
import { Dialog } from '../components/Dialog.tsx'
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
    queryFn: () => request<ConfigVersionInfo[]>('GET', `/projects/${seg(project)}/config/versions`),
  })

  return (
    <div className="flex flex-col gap-2.5">
      <h2 className="m-0 text-sm">{t('config.history')}</h2>
      {blocked && <p className="m-0 text-xs text-muted">{t('config.revertDirty')}</p>}
      {versions.isPending && <p className="m-0 text-muted">{t('page.loading')}</p>}
      {versions.isError && (
        <p role="alert" className="m-0 text-danger">
          {versions.error.message}
        </p>
      )}
      {versions.data?.length === 0 && <p className="m-0 text-muted">{t('config.noHistory')}</p>}
      {versions.data && versions.data.length > 0 && (
        <ol aria-label={t('config.history')} className="m-0 flex list-none flex-col gap-2.5 p-0 text-[13px]">
          {versions.data.map((v) => (
            <li key={v.version} className="flex flex-wrap items-center justify-between gap-2">
              <span className={`font-mono ${v.version === current ? '' : 'text-muted'}`}>v{v.version}</span>
              <span className="flex flex-wrap items-center gap-2">
                <span className="text-muted">
                  {formatTime(v.createdAt)} · {v.tokenName ?? t('config.adminToken')}
                </span>
                {v.version !== current && (
                  <button type="button" className="btn min-h-[36px] px-2.5 text-xs" disabled={blocked} onClick={() => setTarget(v.version)}>
                    {t('config.revert')}
                  </button>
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
          onReverted={(result) => {
            setTarget(null)
            onReverted(result, target)
          }}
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
  const revert = useMutation({
    mutationFn: () => request<ConfigSaveResponse>('POST', `/projects/${seg(project)}/config/revert`, { body: { version, ifMatch } }),
    onSuccess: onReverted,
  })
  return (
    <Dialog title={t('config.revertTitle', { v: version })} onClose={onClose}>
      <p className="m-0 leading-relaxed text-soft">{t('config.revertBody', { v: version })}</p>
      {revert.isError && (
        <p role="alert" className="m-0 rounded-lg bg-danger-bg px-3 py-2 text-danger">
          {revert.error instanceof ApiRequestError ? revert.error.message : t('error.network')}
        </p>
      )}
      <div className="flex justify-end gap-2.5">
        <button type="button" className="btn" onClick={onClose}>
          {t('common.cancel')}
        </button>
        <button type="button" className="btn btn-primary" disabled={revert.isPending} onClick={() => revert.mutate()}>
          {revert.isPending ? t('config.reverting') : t('config.revertConfirm')}
        </button>
      </div>
    </Dialog>
  )
}
