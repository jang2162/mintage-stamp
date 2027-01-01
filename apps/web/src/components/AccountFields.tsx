import { Field, PasswordInput, TextInput } from '@develma/ui'

import { t } from '../strings.ts'
import { FieldError } from './feedback.tsx'

type Props = { value: string; onChange: (value: string) => void; error?: string }

/** 오류를 눌러 본 뒤에 소리 내어 알린다. */
const invalid = (error: string | undefined) => ({ isInvalid: error !== undefined, errorMessage: error && <FieldError>{error}</FieldError> })

export function UsernameField({ value, onChange, error }: Props) {
  return (
    <Field label={t('account.username')} description={t('account.usernameHint')} {...invalid(error)}>
      <TextInput
        name="username"
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full"
      />
    </Field>
  )
}

/** 새로 정하는 비밀번호. */
export function NewPasswordField({ label, value, onChange, error }: Props & { label: string }) {
  return (
    <Field label={label} description={t('account.passwordHint')} {...invalid(error)}>
      <PasswordInput
        name="new-password"
        autoComplete="new-password"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full"
      />
    </Field>
  )
}

/** 지금의 비밀번호, 설정 키, 옛 관리자 토큰처럼 이미 있는 비밀값. */
export function SecretField(props: Props & { label: string; description?: string; autoComplete?: string; autoFocus?: boolean }) {
  const { label, description, autoComplete = 'off', autoFocus, value, onChange, error } = props
  return (
    <Field label={label} description={description} {...invalid(error)}>
      <PasswordInput
        autoComplete={autoComplete}
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full"
      />
    </Field>
  )
}
