import { Divider } from '@develma/ui'

import { t } from '../strings.ts'

/** 「또는」 을 가운데 둔 선. 위아래가 같은 일을 하는 다른 방법일 때 쓴다. */
export function OrDivider() {
  return (
    <div className="flex items-center gap-3 text-sub text-ui-muted">
      <Divider className="flex-1" />
      {t('common.or')}
      <Divider className="flex-1" />
    </div>
  )
}
