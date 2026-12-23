import { AppHeader, Icon, IconButton } from '@develma/ui'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Suspense, useEffect, useState } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router'

import { onUnauthorized, request } from '../api.ts'
import { LoadError, Loading } from '../components/feedback.tsx'
import { t } from '../strings.ts'
import { useIsNarrow } from '../useIsNarrow.ts'
import { Logo } from './Logo.tsx'
import { Nav, NavDrawer } from './Nav.tsx'
import { PageBoundary } from './PageBoundary.tsx'

export const SESSION_QUERY = ['session'] as const

/** 로그인한 화면의 틀: 세션을 확인하고, 없으면 로그인으로 보낸다. */
export function Shell() {
  const navigate = useNavigate()
  const location = useLocation()
  const queryClient = useQueryClient()
  const isNarrow = useIsNarrow()
  const [menuOpen, setMenuOpen] = useState(false)
  const session = useQuery({
    queryKey: SESSION_QUERY,
    queryFn: () => request<{ authenticated: boolean }>('GET', '/session'),
  })
  const authenticated = session.data?.authenticated === true

  // 뒤로 가기로 화면이 바뀌거나 넓은 화면이 되어 메뉴 단추가 사라지면 서랍도 닫는다.
  useEffect(() => setMenuOpen(false), [location.pathname, isNarrow])

  useEffect(() => {
    if (session.data && !session.data.authenticated) onUnauthorized()
  }, [session.data])

  async function logout() {
    try {
      await request('DELETE', '/session')
    } catch {
      // 로그아웃이 실패해도 화면의 데이터는 버린다. 서버 쪽 세션은 만료가 끊는다.
    }
    queryClient.clear()
    navigate('/login', { replace: true })
  }

  if (session.isError) {
    return (
      <div className="p-6">
        <LoadError message={session.error.message || t('error.network')} busy={session.isFetching} onRetry={() => void session.refetch()} />
      </div>
    )
  }
  if (!authenticated) {
    return (
      <div className="p-6">
        <Loading />
      </div>
    )
  }
  return (
    <div className="flex min-h-dvh flex-col md:flex-row">
      <div className="sticky top-0 h-dvh shrink-0 max-md:hidden">
        <Nav onLogout={() => void logout()} />
      </div>
      <AppHeader
        className="sticky top-0 z-20 md:hidden"
        brand={<Logo size="sm" />}
        end={
          <IconButton
            label={t('nav.open')}
            tooltip={false}
            icon={
              <Icon>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <path d="M4 6h16M4 12h16M4 18h16" />
                </svg>
              </Icon>
            }
            aria-haspopup="dialog"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(true)}
          />
        }
      />
      <NavDrawer isOpen={menuOpen} onOpenChange={setMenuOpen} onLogout={() => void logout()} />
      <main className="flex min-w-0 flex-1 flex-col gap-6 px-4 py-6 md:px-10 md:py-8">
        {/* 경로마다 새 경계라 다른 화면으로 옮기면 오류가 걷힌다. */}
        <PageBoundary key={location.pathname}>
          <Suspense fallback={<Loading />}>
            <Outlet />
          </Suspense>
        </PageBoundary>
      </main>
    </div>
  )
}
