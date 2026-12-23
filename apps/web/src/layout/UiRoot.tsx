import { UIProvider } from '@develma/ui'
import type { ReactNode } from 'react'
import { useNavigate } from 'react-router'

/** ui 부품의 href 가 페이지를 새로 열지 않고 라우터로 이동하게 한다. 토스트는 쓰지 않아 자리를 두지 않는다. */
export function UiRoot({ children }: { children: ReactNode }) {
  const navigate = useNavigate()
  return (
    <UIProvider navigate={(to) => void navigate(to)} toastRegion={false}>
      {children}
    </UIProvider>
  )
}
