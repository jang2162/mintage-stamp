import { useEffect } from 'react'
import { useBlocker } from 'react-router'

import { t } from '../strings.ts'
import { Dialog } from './Dialog.tsx'

/**
 * 저장하지 않은 변경이 있으면 떠나기 전에 묻는다. 앱 안 이동은 useBlocker(data router 필요)로 막고 대화상자를 띄우며,
 * 탭 닫기·새로고침은 beforeunload 로 브라우저가 자기 문구로 묻는다.
 * 경로(pathname)가 바뀔 때만 묻는다 — 같은 화면 안의 검색어 변경(편집기의 조합 고르기 등)은 떠나는 것이 아니다.
 */
export function LeaveGuard({ dirty, body }: { dirty: boolean; body: string }) {
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname)
  useEffect(() => {
    if (!dirty) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [dirty])

  if (blocker.state !== 'blocked') return null
  return (
    <Dialog title={t('leave.title')} onClose={() => blocker.reset()}>
      <p className="m-0 text-[13px] text-muted">{body}</p>
      <div className="flex justify-end gap-2.5">
        <button type="button" className="btn" onClick={() => blocker.reset()}>
          {t('leave.stay')}
        </button>
        <button type="button" className="btn btn-danger" onClick={() => blocker.proceed()}>
          {t('leave.go')}
        </button>
      </div>
    </Dialog>
  )
}
