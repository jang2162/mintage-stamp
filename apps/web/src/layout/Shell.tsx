import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Suspense, useEffect } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router'

import { onUnauthorized, request } from '../api.ts'
import { t } from '../strings.ts'
import { Nav } from './Nav.tsx'
import { PageBoundary } from './PageBoundary.tsx'

export const SESSION_QUERY = ['session'] as const

/** 로그인한 화면의 틀: 세션을 확인하고, 없으면 로그인으로 보낸다. */
export function Shell() {
  const navigate = useNavigate()
  const location = useLocation()
  const queryClient = useQueryClient()
  const session = useQuery({
    queryKey: SESSION_QUERY,
    queryFn: () => request<{ authenticated: boolean }>('GET', '/session'),
  })
  const authenticated = session.data?.authenticated === true

  useEffect(() => {
    if (session.data && !session.data.authenticated) onUnauthorized()
  }, [session.data])

  async function logout() {
    try {
      await request('DELETE', '/session')
    } finally {
      // 로그아웃이 실패해도 화면의 데이터는 버린다. 서버 쪽 세션은 만료가 끊는다.
      queryClient.clear()
      navigate('/login', { replace: true })
    }
  }

  if (session.isError) {
    return (
      <p role="alert" className="p-6 text-danger">
        {session.error.message || t('error.network')}
      </p>
    )
  }
  if (!authenticated) {
    return <p className="p-6 text-muted">{t('page.loading')}</p>
  }
  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <Nav onLogout={() => void logout()} />
      <main className="box-border flex min-w-0 flex-1 flex-col gap-6 px-4 py-6 md:px-10 md:py-8">
        {/* 경로마다 새 경계라 다른 화면으로 옮기면 오류가 걷힌다. */}
        <PageBoundary key={location.pathname}>
          <Suspense fallback={<p className="text-muted">{t('page.loading')}</p>}>
            <Outlet />
          </Suspense>
        </PageBoundary>
      </main>
    </div>
  )
}
