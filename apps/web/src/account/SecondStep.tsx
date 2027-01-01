import { Alert, Button, Field, PinInput, TextInput } from '@develma/ui'
import type { SignInState } from '@sillplate/auth/react'
import { useState, type FormEvent } from 'react'

import { FieldError } from '../components/feedback.tsx'
import { OrDivider } from '../components/OrDivider.tsx'
import { t } from '../strings.ts'

type CodeProps = {
  value: string
  onChange: (value: string) => void
  error?: string
  /** 앞에 먼저 채울 칸이 있으면 false */
  autoFocus?: boolean
}

/** 인증 앱의 6자리 코드. */
export function CodeField(props: CodeProps & { label: string }) {
  const { label, value, onChange, error, autoFocus = true } = props
  return (
    <Field label={label} isInvalid={error !== undefined} errorMessage={error && <FieldError>{error}</FieldError>}>
      <PinInput length={6} value={value} onChange={onChange} autoFocus={autoFocus} />
    </Field>
  )
}

export function RecoveryCodeField(props: CodeProps) {
  const { value, onChange, error, autoFocus = true } = props
  return (
    <Field
      label={t('secondFactor.recoveryCode')}
      description={t('secondFactor.recoveryCodeHint')}
      isInvalid={error !== undefined}
      errorMessage={error && <FieldError>{error}</FieldError>}
    >
      <TextInput
        autoFocus={autoFocus}
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        placeholder="XXXXX-XXXXX-XXXXX"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full"
      />
    </Field>
  )
}

/** 비밀번호를 맞힌 뒤의 둘째 단계. 켜 둔 수단만 보인다. */
export function SecondStep({ signIn }: { signIn: SignInState }) {
  const { step, methods, busy, error } = signIn
  const [code, setCode] = useState('')
  const [recoveryCode, setRecoveryCode] = useState('')
  const [missing, setMissing] = useState(false)
  const has = (method: (typeof methods)[number]) => methods.includes(method)

  const show = (next: 'second_factor' | 'recovery_code') => {
    setMissing(false)
    signIn.show(next)
  }
  // 코드 칸에 붙일 오류와 그 밖의 오류(연결, 시도 횟수, 패스키)를 나눈다.
  const wrong = error?.kind === 'second_factor_invalid' ? error.message : undefined
  const other = error && wrong === undefined && (
    <Alert color="danger" live="assertive">
      {error.message}
    </Alert>
  )
  const passkey = (primary: boolean) => (
    <Button color={primary ? 'primary' : 'neutral'} loading={busy} onClick={() => void signIn.signInWithPasskey()}>
      {t('login.passkey')}
    </Button>
  )
  const leave = (
    <Button color="neutral" buttonStyle="plain" onClick={() => signIn.startOver()}>
      {t('login.otherAccount')}
    </Button>
  )

  // 기기를 쓸 수 없고 복구 코드도 다 썼다. 서버의 주소를 바꾸면 이렇게 된다.
  if (methods.length === 0) {
    return (
      <>
        <Alert color="warn" live="polite">
          {t('secondFactor.none')}
        </Alert>
        {leave}
      </>
    )
  }

  if (step === 'recovery_code' || (!has('totp') && !has('passkey'))) {
    const submit = (e: FormEvent) => {
      e.preventDefault()
      setMissing(recoveryCode.trim() === '')
      if (recoveryCode.trim() !== '') void signIn.submitRecoveryCode(recoveryCode)
    }
    return (
      <form noValidate className="flex flex-col gap-5" onSubmit={submit}>
        <RecoveryCodeField
          value={recoveryCode}
          onChange={setRecoveryCode}
          error={missing ? t('secondFactor.recoveryCodeMissing') : wrong}
        />
        {other}
        <Button type="submit" loading={busy}>
          {t('login.submit')}
        </Button>
        {has('totp') ? (
          <Button color="neutral" buttonStyle="plain" onClick={() => show('second_factor')}>
            {t('secondFactor.useCode')}
          </Button>
        ) : has('passkey') ? (
          <Button color="neutral" buttonStyle="plain" onClick={() => show('second_factor')}>
            {t('login.passkey')}
          </Button>
        ) : (
          leave
        )}
      </form>
    )
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const short = code.replace(/\s/g, '').length < 6
    setMissing(short)
    if (!short) void signIn.submitCode(code)
  }
  const recovery = has('recovery_code') && (
    <Button color="neutral" buttonStyle="plain" onClick={() => show('recovery_code')}>
      {t('secondFactor.useRecoveryCode')}
    </Button>
  )
  if (!has('totp')) {
    return (
      <>
        {other}
        {passkey(true)}
        {recovery}
      </>
    )
  }
  return (
    <form noValidate className="flex flex-col gap-5" onSubmit={submit}>
      <CodeField label={t('secondFactor.code')} value={code} onChange={setCode} error={missing ? t('secondFactor.codeMissing') : wrong} />
      {other}
      <Button type="submit" loading={busy}>
        {t('login.submit')}
      </Button>
      {has('passkey') && (
        <>
          <OrDivider />
          {passkey(false)}
        </>
      )}
      {recovery}
    </form>
  )
}
