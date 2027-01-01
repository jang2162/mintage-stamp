import { Card, CardBody, Heading, Link } from '@develma/ui'
import type { ReactNode } from 'react'

import { t } from '../strings.ts'
import { Logo } from './Logo.tsx'

/** 로그인하기 전의 화면. 앱 이름과 카드 하나다. */
export function AuthPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-5 px-4 py-8">
      <Logo size="lg" />
      <Card className="w-full max-w-[440px]">
        <CardBody className="flex flex-col gap-5">
          <Heading level={1} size="md">
            {title}
          </Heading>
          {children}
        </CardBody>
      </Card>
      {/* 주소만 받은 에이전트가 이 화면에서 사용법을 찾는다. target 이 있어야 ui 의 링크가 라우터에 맡기지 않는다. */}
      <p className="m-0 text-sub text-ui-muted">
        {t('login.llmsBefore')}
        <Link href="/llms.txt" target="_top">
          /llms.txt
        </Link>
      </p>
    </main>
  )
}
