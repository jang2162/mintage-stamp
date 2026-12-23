import { Breadcrumb, BreadcrumbItem, Heading } from '@develma/ui'
import type { ReactNode } from 'react'

import { seg } from '../queries.ts'
import { t } from '../strings.ts'

/**
 * 창을 연 단추가 지운 항목과 함께 사라졌을 때 초점이 갈 화면 제목. 창이 닫힐 때 읽는다.
 * TODO(develma-ui): Heading 이 ref 를 받으면 제목에 직접 단다. 0.8.0 에는 없다.
 */
export const pageTitle = {
  get current() {
    return document.querySelector<HTMLElement>('main h1')
  },
}

/** 화면의 머리: 제목, 설명(children), 오른쪽 단추. project 를 주면 그 프로젝트까지의 경로를 위에 보인다. */
export function PageHeader(props: { title: string; project?: string; actions?: ReactNode; children?: ReactNode }) {
  const { title, project, actions, children } = props
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-1.5">
        {project !== undefined && (
          <Breadcrumb aria-label={t('page.breadcrumb')}>
            <BreadcrumbItem href="/">{t('overview.breadcrumb')}</BreadcrumbItem>
            {/* 개요에서는 제목이 곧 프로젝트 이름이라 지금 자리다. */}
            <BreadcrumbItem href={title === project ? undefined : `/p/${seg(project)}`}>{project}</BreadcrumbItem>
          </Breadcrumb>
        )}
        <Heading level={1} tabIndex={-1} className="wrap-anywhere">
          {title}
        </Heading>
        {children}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}
