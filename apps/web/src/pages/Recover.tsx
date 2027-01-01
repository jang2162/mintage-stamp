import { Alert, Button, Field, TextInput } from '@develma/ui'
import { useAuthConfig, useRecovery } from '@sillplate/auth/react'
import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'

import { NewPasswordField } from '../components/AccountFields.tsx'
import { CommandField } from '../components/CommandField.tsx'
import { LoadError, Loading } from '../components/feedback.tsx'
import { auth } from '../auth.ts'
import { AuthPage } from '../layout/AuthPage.tsx'
import { t } from '../strings.ts'
import type { LoginState } from './Login.tsx'

const NEW_LINK = 'docker compose exec mintage mintage-server admin reset-link'

/** 복구 링크로 비밀번호를 새로 정한다. 마치면 로그인 화면으로 간다. */
export function Recover() {
  const page = useAuthConfig({ client: auth })
  return (
    <AuthPage title={t('recover.title')}>
      {page.status === 'loading' && <Loading />}
      {page.status === 'failed' && <LoadError message={page.error.message} onRetry={page.retry} />}
      {page.status === 'ready' && <RecoverSteps />}
    </AuthPage>
  )
}

function RecoverSteps() {
  const navigate = useNavigate()
  const recovery = useRecovery({
    client: auth,
    onDone: (username) => void navigate('/login', { replace: true, state: { recovered: username } satisfies LoginState }),
  })
  const [key, setKey] = useState('')
  const [password, setPassword] = useState('')
  useEffect(() => {
    if (recovery.rejectedKey) setKey(recovery.rejectedKey)
  }, [recovery.rejectedKey])
  const { step, username, error, busy } = recovery

  if (step === 'checking') return <Loading />

  if (step === 'key') {
    const spent = error?.kind === 'recovery_key_invalid'
    const submitKey = (e: FormEvent) => {
      e.preventDefault()
      void recovery.submitKey(key)
    }
    return (
      <form noValidate className="flex flex-col gap-5" onSubmit={submitKey}>
        {error && (
          <Alert color={spent ? 'warn' : 'danger'} live="assertive">
            {error.message}
          </Alert>
        )}
        <Field label={t('recover.key')} description={t('recover.keyHint')}>
          <TextInput
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            placeholder="XXXXX-XXXXX-XXXXX-XXXXX"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            className="w-full"
          />
        </Field>
        {spent && <CommandField showLabel label={t('recover.newLinkCommand')} command={NEW_LINK} />}
        <Button type="submit" loading={busy}>
          {t('setup.next')}
        </Button>
      </form>
    )
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    void recovery.submit(password)
  }
  return (
    <form noValidate className="flex flex-col gap-5" onSubmit={submit}>
      {/* 비밀번호 관리자가 어느 계정의 것인지 알게 한다. */}
      <Field label={t('account.username')}>
        <TextInput name="username" autoComplete="username" readOnly value={username} className="w-full" />
      </Field>
      {recovery.resetsSecondFactor && (
        <Alert color="warn" live="polite">
          {t('recover.resetsSecondFactor')}
        </Alert>
      )}
      <NewPasswordField label={t('account.newPassword')} value={password} onChange={setPassword} error={error?.fields.password} />
      {error && error.fields.password === undefined && (
        <Alert color="danger" live="assertive">
          {error.message}
        </Alert>
      )}
      <Button type="submit" loading={busy}>
        {t('account.changePassword')}
      </Button>
    </form>
  )
}
