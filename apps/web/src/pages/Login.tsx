import { Alert, Button, Card, CardBody, Checkbox, Code, Field, Heading, Link, TextInput } from '@develma/ui'
import { useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'

import { ApiRequestError, request, takeReturnPath } from '../api.ts'
import { FieldError } from '../components/feedback.tsx'
import { Logo } from '../layout/Logo.tsx'
import { SESSION_QUERY } from '../layout/Shell.tsx'
import { t } from '../strings.ts'

/** 관리 토큰으로 세션을 만든다. 성공하면 401 때 기억해 둔 화면(없으면 프로젝트 목록)으로 돌아간다. */
export function Login() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [token, setToken] = useState('')
  const [remember, setRemember] = useState(false)
  const [error, setError] = useState<{ text: string; ofToken: boolean } | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await request('POST', '/session', { body: { token, remember } })
      queryClient.setQueryData(SESSION_QUERY, { authenticated: true })
      navigate(takeReturnPath() ?? '/', { replace: true })
    } catch (err) {
      // 토큰이 틀린 것만 입력 칸의 오류다. 시도 제한이나 끊긴 연결은 토큰을 고쳐도 풀리지 않는다.
      setError(
        err instanceof ApiRequestError ? { text: err.message, ofToken: err.status === 401 } : { text: t('error.network'), ofToken: false },
      )
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-dvh items-center justify-center p-6">
      <Card className="w-full max-w-[420px]">
        <CardBody className="flex flex-col gap-5 py-8">
          <Logo size="lg" />
          <div className="flex flex-col gap-2">
            <Heading level={1} size="md">
              {t('login.title')}
            </Heading>
            <p className="m-0 text-ui-muted">
              {t('login.introBefore')}
              <Code size="sm" className="wrap-anywhere">
                MINTAGE_ADMIN_TOKEN
              </Code>
              {t('login.introAfter')}
            </p>
          </div>
          <form className="flex flex-col gap-4" onSubmit={(e) => void submit(e)}>
            <Field
              label={t('login.token')}
              isInvalid={error?.ofToken === true}
              errorMessage={error?.ofToken && <FieldError>{error.text}</FieldError>}
            >
              {/* 값을 보이는 단추가 있는 PasswordInput 을 쓰지 않는다. 관리 토큰은 붙여 넣는 값이라 화면에 드러낼 까닭이 없다. */}
              <TextInput
                type="password"
                autoComplete="current-password"
                placeholder="ms_..."
                required
                value={token}
                onChange={(e) => setToken(e.target.value)}
                className="w-full"
              />
            </Field>
            <Checkbox isSelected={remember} onChange={setRemember}>
              {t('login.remember')}
            </Checkbox>
            {error && !error.ofToken && (
              <Alert color="danger" live="assertive">
                {error.text}
              </Alert>
            )}
            <Button type="submit" loading={busy}>
              {t('login.submit')}
            </Button>
          </form>
          <p className="m-0 text-sub text-ui-muted">
            {t('login.llmsBefore')}
            {/* 서버가 직접 내는 문서다. target 이 있어야 ui 의 링크가 라우터에 맡기지 않는다. */}
            <Link href="/llms.txt" target="_top">
              /llms.txt
            </Link>
            {t('login.llmsAfter')}
          </p>
        </CardBody>
      </Card>
    </div>
  )
}
