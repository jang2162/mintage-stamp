import { Link } from '@develma/ui'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { lazy, useEffect, useState } from 'react'
import { createBrowserRouter, Outlet, RouterProvider, useNavigate, type RouteObject } from 'react-router'

import { ApiRequestError, setLoginRedirect } from './api.ts'
import { PageHeader } from './layout/PageHeader.tsx'
import { Shell } from './layout/Shell.tsx'
import { UiRoot } from './layout/UiRoot.tsx'
import { Login } from './pages/Login.tsx'
import { Recover } from './pages/Recover.tsx'
import { Setup } from './pages/Setup.tsx'
import { t } from './strings.ts'

// 로그인 뒤 화면은 처음 열 때 받는다. 한 청크에 모두 담으면 빌드가 크기 경고를 낸다. 대기 화면은 Shell 의 Suspense 가 그린다.
const Config = lazy(() => import('./pages/Config.tsx').then((m) => ({ default: m.Config })))
const EditorPage = lazy(() => import('./editor/EditorPage.tsx').then((m) => ({ default: m.EditorPage })))
const Connect = lazy(() => import('./pages/Connect.tsx').then((m) => ({ default: m.Connect })))
const Outputs = lazy(() => import('./pages/Outputs.tsx').then((m) => ({ default: m.Outputs })))
const Overview = lazy(() => import('./pages/Overview.tsx').then((m) => ({ default: m.Overview })))
const Presets = lazy(() => import('./pages/Presets.tsx').then((m) => ({ default: m.Presets })))
const Projects = lazy(() => import('./pages/Projects.tsx').then((m) => ({ default: m.Projects })))
const Security = lazy(() => import('./pages/Security.tsx').then((m) => ({ default: m.Security })))
const Sources = lazy(() => import('./pages/Sources.tsx').then((m) => ({ default: m.Sources })))
const Templates = lazy(() => import('./pages/Templates.tsx').then((m) => ({ default: m.Templates })))
const Tokens = lazy(() => import('./pages/Tokens.tsx').then((m) => ({ default: m.Tokens })))

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // 4xx 는 다시 불러도 같은 답이다(401 은 이미 로그인으로 보냈다). 네트워크·5xx 만 다시 해 본다.
        retry: (count, err) => !(err instanceof ApiRequestError && err.status < 500) && count < 2,
        refetchOnWindowFocus: false,
      },
    },
  })
}

/** 401 때 새로고침 없이 라우터로 로그인에 보낸다. */
function LoginRedirect() {
  const navigate = useNavigate()
  useEffect(() => setLoginRedirect((to) => navigate(to)), [navigate])
  return null
}

function NotFound() {
  return (
    <>
      <PageHeader title={t('page.notFound')} />
      <p className="m-0">
        <Link href="/">{t('page.toProjects')}</Link>
      </p>
    </>
  )
}

/** 라우터 밖에서는 navigate 를 못 쓰므로 모든 화면의 공통 부모로 둔다. */
function Root() {
  return (
    <UiRoot>
      <LoginRedirect />
      <Outlet />
    </UiRoot>
  )
}

/**
 * 앱의 라우트. data router 라야 편집기가 useBlocker 로 저장 안 된 변경을 두고 떠나는 것을 막는다.
 * 테스트는 같은 배열로 createMemoryRouter 를 만든다.
 */
export const routes: RouteObject[] = [
  {
    element: <Root />,
    children: [
      { path: '/setup', element: <Setup /> },
      { path: '/login', element: <Login /> },
      { path: '/recover', element: <Recover /> },
      {
        element: <Shell />,
        children: [
          { index: true, element: <Projects /> },
          { path: 'presets', element: <Presets /> },
          { path: 'tokens', element: <Tokens /> },
          { path: 'security', element: <Security /> },
          {
            path: 'p/:p',
            children: [
              { index: true, element: <Overview /> },
              { path: 'sources', element: <Sources /> },
              { path: 'config', element: <Config /> },
              { path: 'outputs', element: <Outputs /> },
              { path: 'templates', element: <Templates /> },
              { path: 'templates/:name/edit', element: <EditorPage builtin={false} /> },
              { path: 'templates/builtin/:name/edit', element: <EditorPage builtin /> },
              { path: 'connect', element: <Connect /> },
            ],
          },
          { path: '*', element: <NotFound /> },
        ],
      },
    ],
  },
]

export function App() {
  const [queryClient] = useState(createQueryClient)
  const [router] = useState(() => createBrowserRouter(routes))
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
}
