import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { lazy, useEffect, useState } from 'react'
import { BrowserRouter, Link, Route, Routes, useNavigate } from 'react-router'

import { ApiRequestError, setLoginRedirect } from './api.ts'
import { Shell } from './layout/Shell.tsx'
import { Login } from './pages/Login.tsx'
import { t } from './strings.ts'

// 로그인 뒤 화면은 처음 열 때 받는다. 한 청크에 모두 담으면 빌드가 크기 경고를 낸다. 대기 화면은 Shell 의 Suspense 가 그린다.
const Config = lazy(() => import('./pages/Config.tsx').then((m) => ({ default: m.Config })))
const Connect = lazy(() => import('./pages/Connect.tsx').then((m) => ({ default: m.Connect })))
const Outputs = lazy(() => import('./pages/Outputs.tsx').then((m) => ({ default: m.Outputs })))
const Overview = lazy(() => import('./pages/Overview.tsx').then((m) => ({ default: m.Overview })))
const Presets = lazy(() => import('./pages/Presets.tsx').then((m) => ({ default: m.Presets })))
const Projects = lazy(() => import('./pages/Projects.tsx').then((m) => ({ default: m.Projects })))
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
      <h1 className="m-0 text-[26px] font-semibold">{t('page.notFound')}</h1>
      <Link to="/">{t('page.toProjects')}</Link>
    </>
  )
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<Shell />}>
        <Route index element={<Projects />} />
        <Route path="presets" element={<Presets />} />
        <Route path="tokens" element={<Tokens />} />
        <Route path="p/:p">
          <Route index element={<Overview />} />
          <Route path="sources" element={<Sources />} />
          <Route path="config" element={<Config />} />
          <Route path="outputs" element={<Outputs />} />
          <Route path="templates" element={<Templates />} />
          <Route path="connect" element={<Connect />} />
        </Route>
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  )
}

export function App() {
  const [queryClient] = useState(createQueryClient)
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <LoginRedirect />
        <AppRoutes />
      </BrowserRouter>
    </QueryClientProvider>
  )
}
