import { Alert, Button, Field, Heading, Radio, RadioGroup, TextInput } from '@develma/ui'
import { useAuthConfig, useEnrollment, useSetup } from '@sillplate/auth/react'
import type { AuthPageConfig, SessionUser, SignInPolicy } from '@sillplate/auth/react'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState, type FormEvent } from 'react'
import { Navigate, useNavigate } from 'react-router'

import { EnrollPage } from '../account/Enrollment.tsx'
import { takeReturnPath } from '../api.ts'
import { auth, SESSION_QUERY } from '../auth.ts'
import { NewPasswordField, SecretField, UsernameField } from '../components/AccountFields.tsx'
import { CommandField } from '../components/CommandField.tsx'
import { FieldError, LoadError, Loading } from '../components/feedback.tsx'
import { AuthPage } from '../layout/AuthPage.tsx'
import { t } from '../strings.ts'

const COMPOSE = 'docker compose'
const NEW_KEY = `${COMPOSE} exec mintage mintage-server setup key`
const SHOW_LOG = `${COMPOSE} logs mintage`

/** 로그의 링크로 여는 첫 설정. 0.2.x 를 쓰던 서버에서는 「로그인 계정 만들기」다. */
export function Setup() {
  const page = useAuthConfig({ client: auth })
  if (page.status === 'failed') {
    return (
      <AuthPage title={t('setup.title')}>
        <LoadError message={page.error.message} onRetry={page.retry} />
      </AuthPage>
    )
  }
  if (page.status === 'loading') {
    return (
      <AuthPage title={t('setup.title')}>
        <Loading />
      </AuthPage>
    )
  }
  return page.config.setup?.required ? <SetupSteps config={page.config} /> : <Navigate to="/" replace />
}

function SetupSteps({ config }: { config: AuthPageConfig }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const enter = (user: SessionUser) => {
    queryClient.setQueryData(SESSION_QUERY, user)
    void navigate(takeReturnPath() ?? '/', { replace: true })
  }
  const toLogin = () => void navigate('/login', { replace: true })
  // 비밀번호만 쓰기로 했으면 한 번 권한다. 이미 로그인됐으므로 건너뛰어도 된다.
  const offersPasskey = config.secondFactors.includes('passkey') && auth.supportsPasskeys()
  const [offered, setOffered] = useState<SessionUser | null>(null)
  const setup = useSetup({
    config,
    client: auth,
    onDone: (user) => (offersPasskey ? setOffered(user) : enter(user)),
    onAlreadyDone: toLogin,
  })
  const policies = config.setup?.required ? config.setup.signInPolicies : []
  const adopted = config.setup?.required === true && config.setup.previousToken

  // 단계가 바뀌어도 입력한 것이 남게 여기에 둔다.
  const [key, setKey] = useState('')
  const [proof, setProof] = useState('')
  const [organizationName, setOrganizationName] = useState('')
  const [signInPolicy, setSignInPolicy] = useState<SignInPolicy>(policies[0] ?? 'password')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [missing, setMissing] = useState(false)
  // 링크로 왔다가 확인하지 못한 키를 다시 입력하지 않게 한다.
  useEffect(() => {
    if (setup.rejectedKey) setKey(setup.rejectedKey)
  }, [setup.rejectedKey])

  const { step, asksProof, error, busy } = setup

  if (offered) return <PasskeyOffer user={offered} onDone={enter} />
  if (step === 'enroll') return <EnrollPage methods={setup.methods} onDone={enter} onExpired={toLogin} />

  if (step === 'checking') {
    return (
      <AuthPage title={adopted ? t('setup.adoptTitle') : t('setup.title')}>
        <Loading />
      </AuthPage>
    )
  }

  if (step === 'expired') {
    return (
      <AuthPage title={t('setup.title')}>
        <Alert color="warn" live="polite" title={t('setup.expired')}>
          {t('setup.expiredBody')}
        </Alert>
        <CommandField label={t('setup.newKeyCommand')} command={NEW_KEY} />
      </AuthPage>
    )
  }

  if (step === 'key') {
    const wrong = missing ? t('setup.keyMissing') : error?.kind === 'setup_key_invalid' ? error.message : undefined
    const submitKey = (e: FormEvent) => {
      e.preventDefault()
      setMissing(key.trim() === '')
      if (key.trim() !== '') void setup.submitKey(key)
    }
    return (
      <AuthPage title={t('setup.title')}>
        <form noValidate className="flex flex-col gap-4" onSubmit={submitKey}>
          <Field
            label={t('setup.key')}
            description={t('setup.keyHint')}
            isInvalid={wrong !== undefined}
            errorMessage={wrong && <FieldError>{wrong}</FieldError>}
          >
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
          <CommandField label={t('setup.logCommand')} command={SHOW_LOG} />
          {error && wrong === undefined && <Problem message={error.message} />}
          <Button type="submit" loading={busy}>
            {t('setup.next')}
          </Button>
        </form>
      </AuthPage>
    )
  }

  const ofProof = error !== null && ['setup_key_invalid', 'setup_key_expired', 'previous_token_invalid'].includes(error.kind)
  const wrongProof = missing ? t('setup.proofMissing') : ofProof ? error.message : undefined
  const fields = error?.fields ?? {}
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const noProof = asksProof && proof.trim() === ''
    setMissing(noProof)
    if (!noProof) void setup.submit({ proof, organizationName, signInPolicy, username, password })
  }
  return (
    <AuthPage title={adopted ? t('setup.adoptTitle') : t('setup.title')}>
      {adopted && <p className="m-0 text-ui-muted">{t('setup.adoptIntro')}</p>}
      <form noValidate className="flex flex-col gap-5" onSubmit={submit}>
        {asksProof && (
          <SecretField label={t('setup.proof')} description={t('setup.proofHint')} value={proof} onChange={setProof} error={wrongProof} />
        )}
        <Field
          label={t('setup.organization')}
          isInvalid={fields.organizationName !== undefined}
          errorMessage={fields.organizationName && <FieldError>{fields.organizationName}</FieldError>}
        >
          <TextInput
            autoComplete="organization"
            value={organizationName}
            onChange={(e) => setOrganizationName(e.target.value)}
            className="w-full"
          />
        </Field>
        {/* 고를 것이 하나면 묻지 않는다. */}
        {policies.length > 1 && (
          <Field label={t('setup.signIn')}>
            <RadioGroup value={signInPolicy} onChange={(value) => setSignInPolicy(value as SignInPolicy)}>
              {policies.map((policy) => (
                <Radio key={policy} value={policy}>
                  {policy === 'password' ? (
                    t('setup.signInPassword')
                  ) : (
                    <span className="flex flex-col">
                      {t('setup.signInSecondFactor')}
                      <span className="text-sub text-ui-muted">{t('setup.signInSecondFactorHint')}</span>
                    </span>
                  )}
                </Radio>
              ))}
            </RadioGroup>
          </Field>
        )}
        <Heading level={2} size="md">
          {adopted ? t('setup.newAccount') : t('setup.adminAccount')}
        </Heading>
        <UsernameField value={username} onChange={setUsername} error={fields.username} />
        <NewPasswordField label={t('account.password')} value={password} onChange={setPassword} error={fields.password} />
        {/* 칸에 붙인 오류는 되풀이하지 않는다. */}
        {error && !ofProof && Object.keys(fields).length === 0 && <Problem message={error.message} />}
        <Button type="submit" loading={busy}>
          {adopted ? t('setup.adoptSubmit') : t('setup.submit')}
        </Button>
      </form>
    </AuthPage>
  )
}

/** 첫 설정 바로 뒤. 비밀번호로도 계속 로그인할 수 있다. */
function PasskeyOffer({ user, onDone }: { user: SessionUser; onDone: (user: SessionUser) => void }) {
  const enrollment = useEnrollment({ methods: ['passkey'], client: auth, onDone, onExpired: () => onDone(user) })
  return (
    <AuthPage title={t('passkey.offerTitle')}>
      <p className="m-0 text-ui-muted">{t('passkey.offer')}</p>
      {enrollment.error && <Problem message={enrollment.error.message} />}
      <Button loading={enrollment.busy} onClick={() => void enrollment.addPasskey()}>
        {t('passkey.offerTitle')}
      </Button>
      <Button color="neutral" buttonStyle="plain" onClick={() => onDone(user)}>
        {t('common.later')}
      </Button>
    </AuthPage>
  )
}

function Problem({ message }: { message: string }) {
  return (
    <Alert color="danger" live="assertive">
      {message}
    </Alert>
  )
}
