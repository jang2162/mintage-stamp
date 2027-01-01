import { Alert, Button, CopyField, Field, List, ListItem, SystemIcon } from '@develma/ui'
import { useEnrollment } from '@sillplate/auth/react'
import type { AuthError, EnrollmentState, FactorMethod, SessionUser } from '@sillplate/auth/react'
import { useState, type FormEvent } from 'react'

import { auth } from '../auth.ts'
import { QrCode } from '../components/QrCode.tsx'
import { AuthPage } from '../layout/AuthPage.tsx'
import { t } from '../strings.ts'
import { RecoveryCodes } from './RecoveryCodes.tsx'
import { CodeField } from './SecondStep.tsx'

/** 2단계 인증이 필수인 서버에서, 등록해야 로그인되는 사람의 화면. 복구 코드를 보일 때까지 이 화면에 있다. */
export function EnrollPage(props: {
  methods: readonly FactorMethod[]
  onDone: (user: SessionUser) => void
  onExpired: (error: AuthError) => void
  /** 비밀번호부터 다시. 첫 설정에서는 다른 계정이 없어 주지 않는다. */
  onLeave?: () => void
}) {
  const { methods, onDone, onExpired, onLeave } = props
  const enrollment = useEnrollment({ methods, client: auth, onDone, onExpired })

  if (enrollment.step === 'recovery_codes') {
    return (
      <AuthPage title={t('codes.title')}>
        <RecoveryCodes codes={enrollment.recoveryCodes} />
        <Button onClick={enrollment.finish}>{t('common.done')}</Button>
      </AuthPage>
    )
  }
  if (enrollment.step === 'totp') {
    return (
      <AuthPage title={t('totp.title')}>
        <TotpForm enrollment={enrollment} />
      </AuthPage>
    )
  }
  return (
    <AuthPage title={t('enroll.title')}>
      <p className="m-0 text-ui-muted">{t('enroll.required')}</p>
      <div className="overflow-hidden rounded-md border border-ui-border">
        <List divider aria-label={t('enroll.title')}>
          {enrollment.methods.includes('passkey') && (
            <ListItem title={t('passkey.name')} action={<SystemIcon name="chevronRight" />} onClick={() => void enrollment.addPasskey()}>
              {t('passkey.hint')}
            </ListItem>
          )}
          {enrollment.methods.includes('totp') && (
            <ListItem title={t('totp.name')} action={<SystemIcon name="chevronRight" />} onClick={() => void enrollment.startTotp()}>
              {t('totp.hint')}
            </ListItem>
          )}
        </List>
      </div>
      {enrollment.error && (
        <Alert color="danger" live="assertive">
          {enrollment.error.message}
        </Alert>
      )}
      {onLeave && (
        <Button color="neutral" buttonStyle="plain" onClick={onLeave}>
          {t('login.otherAccount')}
        </Button>
      )}
    </AuthPage>
  )
}

/** 네 글자씩 띄운다. 앱에 손으로 옮겨 적기 쉽고, 앱은 띄어쓰기를 무시한다. */
const grouped = (secret: string) => secret.replace(/(.{4})(?=.)/g, '$1 ')

/** 인증 앱에 넣고, 앱에 나온 코드로 확인한다. */
export function TotpForm({ enrollment }: { enrollment: EnrollmentState }) {
  const { totp, busy, error } = enrollment
  const [code, setCode] = useState('')
  const [missing, setMissing] = useState(false)
  const wrong = error?.kind === 'second_factor_invalid' ? error.message : undefined
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const short = code.replace(/\s/g, '').length < 6
    setMissing(short)
    if (!short) void enrollment.submitCode(code)
  }
  return (
    <form noValidate className="flex flex-col gap-5" onSubmit={submit}>
      <p className="m-0 text-ui-muted">{t('totp.scan')}</p>
      <QrCode text={totp?.uri ?? ''} label={t('totp.qr')} />
      <Field label={t('totp.secret')}>
        <CopyField value={grouped(totp?.secret ?? '')} className="w-full" />
      </Field>
      <CodeField label={t('totp.code')} value={code} onChange={setCode} error={missing ? t('secondFactor.codeMissing') : wrong} />
      {error && wrong === undefined && (
        <Alert color="danger" live="assertive">
          {error.message}
        </Alert>
      )}
      <Button type="submit" loading={busy}>
        {t('common.register')}
      </Button>
      <Button color="neutral" buttonStyle="plain" onClick={enrollment.back}>
        {t('common.back')}
      </Button>
    </form>
  )
}
