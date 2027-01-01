import { Alert, Button, Dialog } from '@develma/ui'
import { useAuthRequest } from '@sillplate/auth/react'
import { useEffect, useState } from 'react'

import { onUnauthorized } from '../api.ts'
import { auth } from '../auth.ts'
import { NewPasswordField, SecretField } from '../components/AccountFields.tsx'
import { FormDialog } from '../components/FormDialog.tsx'
import { t } from '../strings.ts'

/** 로그인한 사람의 비밀번호를 바꾼다. 다른 브라우저의 로그인은 모두 끊긴다. */
export function ChangePassword({ username, onClose }: { username: string; onClose: () => void }) {
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [done, setDone] = useState(false)
  const change = useAuthRequest(auth.changePassword, () => setDone(true))
  const { error, busy } = change
  // 그사이 로그인이 끊겼으면 여기서 할 수 있는 일이 없다.
  useEffect(() => {
    if (error?.kind === 'unauthenticated') onUnauthorized()
  }, [error])

  if (done) {
    return (
      <Dialog
        isOpen
        isDismissable
        title={t('account.changePassword')}
        onOpenChange={onClose}
        footer={
          <Button color="neutral" onClick={onClose}>
            {t('common.ok')}
          </Button>
        }
      >
        <Alert color="success" live="polite">
          {t('account.passwordChanged')}
        </Alert>
      </Dialog>
    )
  }

  const wrong = error?.kind === 'invalid_credentials'
  const other = error && !wrong && error.fields.newPassword === undefined
  return (
    <FormDialog
      title={t('account.changePassword')}
      submitLabel={t('account.change')}
      busy={busy}
      error={other && error.message}
      onClose={onClose}
      onSubmit={() => void change.submit({ currentPassword, newPassword })}
    >
      <input type="text" name="username" autoComplete="username" value={username} readOnly hidden />
      <SecretField
        label={t('account.currentPassword')}
        autoComplete="current-password"
        value={currentPassword}
        onChange={setCurrentPassword}
        error={wrong ? t('account.currentPasswordWrong') : undefined}
      />
      <NewPasswordField label={t('account.newPassword')} value={newPassword} onChange={setNewPassword} error={error?.fields.newPassword} />
    </FormDialog>
  )
}
