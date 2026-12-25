import { Card, CardBody, CardHeader, Heading } from '@develma/ui'
import { useId, type ReactNode } from 'react'

/** 제목이 있는 카드 하나. 제목이 그 구역의 이름이 된다. className 은 놓이는 자리, bodyClassName 은 안의 배치다. */
export function Panel(props: {
  title: ReactNode
  /** 제목 줄 오른쪽의 단추나 링크 */
  actions?: ReactNode
  /** 구역의 이름이 보이는 제목과 다를 때 */
  label?: string
  /** 감싼 `<form>` 이나 `<nav>` 가 이름을 가질 때. 카드는 구역이 아니게 된다. */
  titleId?: string
  className?: string
  bodyClassName?: string
  /** 없으면 제목 줄만 그린다. */
  children?: ReactNode
}) {
  const { title, actions, label, titleId, className, bodyClassName, children } = props
  const ownId = useId()
  const region = titleId === undefined ? { role: 'region', 'aria-label': label, 'aria-labelledby': label ? undefined : ownId } : {}
  return (
    <Card {...region} className={className}>
      <CardHeader className="flex-wrap justify-between">
        <Heading level={2} size="title" id={titleId ?? ownId} className="min-w-0 wrap-anywhere">
          {title}
        </Heading>
        {actions}
      </CardHeader>
      {children !== undefined && <CardBody className={bodyClassName}>{children}</CardBody>}
    </Card>
  )
}
