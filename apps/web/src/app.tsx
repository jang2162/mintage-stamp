import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { BrowserRouter, Link, Route, Routes, useNavigate, useParams } from 'react-router'

import { ApiRequestError, setLoginRedirect } from './api.ts'
import { Shell } from './layout/Shell.tsx'
import { Config } from './pages/Config.tsx'
import { Connect } from './pages/Connect.tsx'
import { Login } from './pages/Login.tsx'
import { Outputs } from './pages/Outputs.tsx'
import { Overview } from './pages/Overview.tsx'
import { Projects } from './pages/Projects.tsx'
import { Sources } from './pages/Sources.tsx'
import { Templates } from './pages/Templates.tsx'
import { t, type StringKey } from './strings.ts'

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

/** 아직 만들지 않은 화면의 빈 자리. */
function Placeholder({ page }: { page: StringKey }) {
  const { p } = useParams()
  return (
    <>
      <header>
        {p !== undefined && <div className="font-mono text-[13px] text-muted">{p}</div>}
        <h1 className="mt-1.5 mb-0 text-[26px] font-semibold">{t(page)}</h1>
      </header>
      <p className="m-0 text-muted">{t('page.placeholder', { page: t(page) })}</p>
    </>
  )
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
        <Route path="presets" element={<Placeholder page="nav.presets" />} />
        <Route path="tokens" element={<Placeholder page="nav.tokens" />} />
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
