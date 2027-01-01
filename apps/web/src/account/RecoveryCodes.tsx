import { Alert, Button } from '@develma/ui'
import { useState } from 'react'

import { t } from '../strings.ts'

const FILE = 'mintage-stamp-recovery-codes.txt'

/** 새로 만든 복구 코드. 지금만 볼 수 있어, 누르지 않고 지나가지 않게 부르는 쪽이 「완료」 를 둔다. */
export function RecoveryCodes({ codes }: { codes: readonly string[] }) {
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(codes.join('\n'))
      setCopied('yes')
    } catch {
      setCopied('failed')
    }
  }
  const save = () => {
    const url = URL.createObjectURL(new Blob([`${window.location.host}\n\n${codes.join('\n')}\n`], { type: 'text/plain' }))
    const link = document.createElement('a')
    link.href = url
    link.download = FILE
    link.click()
    URL.revokeObjectURL(url)
  }
  return (
    <>
      <Alert color="warn" title={t('codes.onlyNow')}>
        {t('codes.body')}
      </Alert>
      <ul aria-label={t('codes.title')} className="m-0 grid list-none grid-cols-2 gap-x-4 gap-y-2 p-0 font-mono text-sub">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      {copied === 'failed' && (
        <Alert color="danger" live="assertive">
          {t('codes.copyFailed')}
        </Alert>
      )}
      <div className="flex gap-2">
        <Button color="neutral" className="flex-1" onClick={() => void copy()}>
          <span aria-live="polite">{t(copied === 'yes' ? 'codes.copied' : 'common.copy')}</span>
        </Button>
        <Button color="neutral" className="flex-1" onClick={save}>
          {t('codes.save')}
        </Button>
      </div>
    </>
  )
}
