import { Alert, Button, Dialog } from '@develma/ui'
import type { ConfirmationState, SecurityOverview } from '@sillplate/auth/react'
import { useState } from 'react'

import { auth } from '../auth.ts'
import { SecretField } from '../components/AccountFields.tsx'
import { FormDialog } from '../components/FormDialog.tsx'
import { t, type StringKey } from '../strings.ts'
import { CodeField, RecoveryCodeField } from './SecondStep.tsx'

/** 비밀번호만(2단계 인증을 켜지 않은 계정), 비밀번호와 코드, 비밀번호와 복구 코드, 패스키. */
type Way = 'password' | 'totp' | 'recovery' | 'passkey'

const SWITCH: Record<Way, StringKey> = {
  password: 'confirm.usePassword',
  totp: 'confirm.useCode',
  recovery: 'confirm.useRecoveryCode',
  passkey: 'confirm.usePasskey',
}

/** 이 사람이 지금 쓸 수 있는 방법. 앞의 것을 먼저 보인다. */
function waysOf(overview: SecurityOverview): Way[] {
  const passkey: Way[] = overview.passkeys.length > 0 && auth.supportsPasskeys() ? ['passkey'] : []
  if (!overview.enabled) return ['password', ...passkey]
  return [...(overview.totp ? (['totp'] as const) : []), ...passkey, ...(overview.recoveryCodesLeft > 0 ? (['recovery'] as const) : [])]
}

/** 보안 설정을 바꾸기 전의 본인 확인. 로그인한 지 10분이 지났을 때만 나온다. */
export function ConfirmIdentity({ confirmation, overview }: { confirmation: ConfirmationState; overview: SecurityOverview }) {
  const ways = waysOf(overview)
  const [way, setWay] = useState<Way>(ways[0] ?? 'password')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [recoveryCode, setRecoveryCode] = useState('')
  // 비밀번호부터 채운다. 창이 열린 채로 방법만 바꿨으면 누른 단추가 사라지므로 새로 나온 칸으로 간다.
  const [switched, setSwitched] = useState(false)
  const { busy, error, cancel } = confirmation

  const others = ways.filter((w) => w !== way)
  const switches = others.length > 0 && (
    <div className="flex flex-wrap gap-x-4">
      {others.map((other) => (
        <Button
          key={other}
          size="sm"
          color="neutral"
          buttonStyle="plain"
          onClick={() => {
            setSwitched(way !== 'passkey')
            setWay(other)
          }}
        >
          {t(SWITCH[other])}
        </Button>
      ))}
    </div>
  )
  const wrongPassword = error?.kind === 'invalid_credentials' ? t('account.currentPasswordWrong') : undefined
  const wrongCode = error?.kind === 'second_factor_invalid' ? error.message : undefined
  const other = error && wrongPassword === undefined && wrongCode === undefined ? error.message : undefined

  if (way === 'passkey') {
    return (
      <Dialog
        isOpen
        isDismissable
        title={t('confirm.title')}
        onOpenChange={(open) => {
          if (!open) cancel()
        }}
        footer={
          <>
            <Button color="neutral" onClick={cancel}>
              {t('common.cancel')}
            </Button>
            <Button loading={busy} onClick={() => void confirmation.submitPasskey()}>
              {t('confirm.passkey')}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <p className="m-0">{t('passkey.hintConfirm')}</p>
          {error && (
            <Alert color="danger" live="assertive">
              {error.message}
            </Alert>
          )}
          {switches}
        </div>
      </Dialog>
    )
  }
  const submit = () => {
    const more = way === 'totp' ? { code } : way === 'recovery' ? { recoveryCode } : {}
    void confirmation.submit({ password, ...more })
  }
  return (
    <FormDialog title={t('confirm.title')} submitLabel={t('common.ok')} busy={busy} error={other} onClose={cancel} onSubmit={submit}>
      <SecretField
        label={t('account.password')}
        autoComplete="current-password"
        autoFocus
        value={password}
        onChange={setPassword}
        error={wrongPassword}
      />
      {way === 'totp' && (
        <CodeField label={t('secondFactor.code')} value={code} onChange={setCode} error={wrongCode} autoFocus={switched} />
      )}
      {way === 'recovery' && <RecoveryCodeField value={recoveryCode} onChange={setRecoveryCode} error={wrongCode} autoFocus={switched} />}
      {switches}
    </FormDialog>
  )
}
