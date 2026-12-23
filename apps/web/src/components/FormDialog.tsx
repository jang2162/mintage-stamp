import { Alert, Button, Dialog } from '@develma/ui'
import { useId, type ReactNode } from 'react'

import { t } from '../strings.ts'

/** 입력을 받는 대화상자. 저장하거나 만드는 일에 쓰고, 되돌릴 수 없는 일을 묻는 것은 ui 의 ConfirmDialog 다. 첫 입력에 autoFocus 를 준다. */
export function FormDialog(props: {
  title: string
  submitLabel: string
  cancelLabel?: string
  busy?: boolean
  /** 보낼 수 없는 상태(고를 것을 아직 못 받은 때 등). */
  disabled?: boolean
  /** 어느 칸의 문제도 아닌 오류. 칸의 오류는 그 Field 에 둔다. */
  error?: ReactNode
  onSubmit: () => void
  onClose: () => void
  children: ReactNode
}) {
  const { title, submitLabel, cancelLabel = t('common.cancel'), busy = false, disabled, error, onSubmit, onClose, children } = props
  const formId = useId()
  return (
    <Dialog
      isOpen
      isDismissable
      title={title}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      footer={
        <>
          <Button color="neutral" onClick={onClose}>
            {cancelLabel}
          </Button>
          <Button type="submit" form={formId} loading={busy} disabled={disabled}>
            {submitLabel}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          onSubmit()
        }}
      >
        {children}
        {error && (
          <Alert color="danger" live="assertive">
            {error}
          </Alert>
        )}
      </form>
    </Dialog>
  )
}
