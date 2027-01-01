import { Alert, Button, Field, TextInput } from '@develma/ui'
import { useAuthConfig, useSignIn } from '@sillplate/auth/react'
import type { AuthError, AuthPageConfig, SessionUser } from '@sillplate/auth/react'
import { useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router'

import { EnrollPage } from '../account/Enrollment.tsx'
import { RecoveryCodes } from '../account/RecoveryCodes.tsx'
import { SecondStep } from '../account/SecondStep.tsx'
import { takeReturnPath } from '../api.ts'
import { auth, SESSION_QUERY } from '../auth.ts'
import { SecretField } from '../components/AccountFields.tsx'
import { LoadError, Loading } from '../components/feedback.tsx'
import { OrDivider } from '../components/OrDivider.tsx'
import { AuthPage } from '../layout/AuthPage.tsx'
import { t } from '../strings.ts'

/** 복구를 마치고 왔으면 누구의 비밀번호를 바꿨는지. */
export type LoginState = { recovered?: string } | null

/** 계정으로 로그인한다. 아직 첫 설정을 마치지 않은 서버면 그 화면으로 보낸다. */
export function Login() {
  const page = useAuthConfig({ client: auth })
  if (page.status === 'ready' && page.config.setup?.required) return <Navigate to="/setup" replace />
  if (page.status === 'ready') return <LoginSteps config={page.config} />
  return (
    <AuthPage title={t('login.title')}>
      {page.status === 'loading' && <Loading />}
      {page.status === 'failed' && <LoadError message={page.error.message} onRetry={page.retry} />}
    </AuthPage>
  )
}

function LoginSteps({ config }: { config: AuthPageConfig }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { recovered = '' } = (useLocation().state as LoginState) ?? {}
  const [login, setLogin] = useState(recovered)
  const [password, setPassword] = useState('')
  const enter = (user: SessionUser) => {
    queryClient.setQueryData(SESSION_QUERY, user)
    // 401 때 기억해 둔 화면이 있으면 거기로 돌아간다.
    void navigate(takeReturnPath() ?? '/', { replace: true })
  }
  const signIn = useSignIn({ client: auth, onDone: enter })
  const { step, error } = signIn
  const startOver = (error?: AuthError) => {
    setPassword('')
    signIn.startOver(error)
  }

  if (step === 'enroll') {
    return <EnrollPage methods={signIn.enrollable} onDone={enter} onExpired={startOver} onLeave={() => startOver()} />
  }
  // 마지막 복구 코드를 썼거나, 패스키만 등록한 뒤에 서버가 2단계 인증을 필수로 바꿨다.
  if (step === 'recovery_codes') {
    return (
      <AuthPage title={t('codes.title')}>
        <RecoveryCodes codes={signIn.recoveryCodes} />
        <Button onClick={signIn.finish}>{t('common.done')}</Button>
      </AuthPage>
    )
  }
  if (step === 'second_factor' || step === 'recovery_code') {
    return (
      <AuthPage title={t('secondFactor.title')}>
        <SecondStep signIn={{ ...signIn, startOver }} />
      </AuthPage>
    )
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    void signIn.submitPassword({ login, password })
  }
  return (
    <AuthPage title={t('login.title')}>
      <form noValidate className="flex flex-col gap-5" onSubmit={submit}>
        {recovered !== '' && error === null && (
          <Alert color="success" live="polite">
            {t('login.recovered')}
          </Alert>
        )}
        <Field label={t('login.login')}>
          <TextInput
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            value={login}
            onChange={(e) => setLogin(e.target.value)}
            className="w-full"
          />
        </Field>
        <SecretField
          label={t('account.password')}
          description={t('login.forgot')}
          autoComplete="current-password"
          value={password}
          onChange={setPassword}
        />
        {/* 사용자 이름이 틀렸는지 비밀번호가 틀렸는지 서버가 알려 주지 않으므로 한 칸의 오류로 붙이지 않는다. */}
        {error && (
          <Alert color="danger" live="assertive">
            {error.message}
          </Alert>
        )}
        <Button type="submit" loading={signIn.busy}>
          {t('login.submit')}
        </Button>
        {/* 이 서버에 패스키를 등록한 사람이 있을 때만 온다. */}
        {config.methods.includes('passkey') && auth.supportsPasskeys() && (
          <>
            <OrDivider />
            <Button color="neutral" loading={signIn.busy} onClick={() => void signIn.signInWithPasskey()}>
              {t('login.passkey')}
            </Button>
          </>
        )}
      </form>
    </AuthPage>
  )
}
