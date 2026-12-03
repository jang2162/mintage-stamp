import { useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'

import { ApiRequestError, request, takeReturnPath } from '../api.ts'
import { Logo } from '../layout/Logo.tsx'
import { SESSION_QUERY } from '../layout/Shell.tsx'
import { t } from '../strings.ts'

/** 관리 토큰으로 세션을 만든다. 성공하면 401 때 기억해 둔 화면(없으면 프로젝트 목록)으로 돌아간다. */
export function Login() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [token, setToken] = useState('')
  const [remember, setRemember] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await request('POST', '/session', { body: { token, remember } })
      queryClient.setQueryData(SESSION_QUERY, { authenticated: true })
      navigate(takeReturnPath() ?? '/', { replace: true })
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : t('error.network'))
      setBusy(false)
    }
  }

  return (
    <div className="box-border flex min-h-screen items-center justify-center p-6">
      <div className="box-border flex w-full max-w-[400px] flex-col gap-[22px] rounded-2xl border border-line bg-panel px-6 py-9 sm:px-8">
        <Logo size="lg" />
        <div>
          <h1 className="m-0 text-[22px] font-bold">{t('login.title')}</h1>
          <p className="mt-2 mb-0 leading-relaxed text-muted">
            {t('login.introBefore')}
            <span className="font-mono">MINTAGE_ADMIN_TOKEN</span>
            {t('login.introAfter')}
          </p>
        </div>
        <form className="flex flex-col gap-4" onSubmit={(e) => void submit(e)}>
          <label className="flex flex-col gap-1.5 text-[13px] text-soft">
            {t('login.token')}
            <input
              type="password"
              autoComplete="current-password"
              placeholder="ms_..."
              required
              value={token}
              onChange={(e) => setToken(e.target.value)}
              className="field font-mono"
            />
          </label>
          <label className="flex min-h-11 items-center gap-2 text-[13px] text-soft">
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
              className="m-0 size-[18px] accent-accent"
            />
            {t('login.remember')}
          </label>
          {error && (
            <p role="alert" className="m-0 rounded-lg bg-danger-bg px-3 py-2 text-danger">
              {error}
            </p>
          )}
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? t('login.submitting') : t('login.submit')}
          </button>
        </form>
        <p className="m-0 text-xs leading-relaxed text-muted">
          {t('login.llmsBefore')}
          {/* 서버가 직접 내는 문서라 라우터 링크가 아니라 보통 링크다. */}
          <a href="/llms.txt">/llms.txt</a>
          {t('login.llmsAfter')}
        </p>
      </div>
    </div>
  )
}
