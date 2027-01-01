import {
  Alert,
  Button,
  Cell,
  Code,
  Column,
  ConfirmDialog,
  CopyField,
  EmptyState,
  Field,
  NativeSelect,
  Row,
  Table,
  TableBody,
  TableHeader,
  TextInput,
} from '@develma/ui'
import type { ProjectSummary, TokenInfo } from '@mintage/core/light'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'

import { ApiRequestError, request, requestList } from '../api.ts'
import { FieldError, LoadError, Loading } from '../components/feedback.tsx'
import { FormDialog } from '../components/FormDialog.tsx'
import { formatDate, formatMonthDay, formatWhen, isToday } from '../format.ts'
import { PageHeader, pageTitle } from '../layout/PageHeader.tsx'
import { queryKeys, seg } from '../queries.ts'
import { t, type StringKey } from '../strings.ts'

type Scope = TokenInfo['scope']
/** POST /tokens 의 답. token 은 평문이고 이때 한 번만 온다. */
type Issued = { id: string; name: string; scope: Scope; project: string | null; token: string }

const SCOPES: Record<Scope, { label: StringKey; hint: StringKey }> = {
  read: { label: 'tokens.scopeRead', hint: 'tokens.scopeReadHint' },
  push: { label: 'tokens.scopePush', hint: 'tokens.scopePushHint' },
  admin: { label: 'tokens.scopeAdmin', hint: 'tokens.scopeAdminHint' },
}

function errorText(err: unknown): string {
  return err instanceof ApiRequestError ? err.message : t('error.network')
}

/** 토큰: 발급(평문은 한 번만), 목록, 폐기. */
export function Tokens() {
  const tokens = useQuery({ queryKey: queryKeys.tokens, queryFn: () => request<TokenInfo[]>('GET', '/tokens') })
  const [issuing, setIssuing] = useState(false)
  // 평문은 이 화면의 상태에만 둔다 — 질의·변경 캐시나 주소, 저장소에 두면 화면을 떠난 뒤에도 남는다.
  const [issued, setIssued] = useState<Issued | null>(null)
  const [revoking, setRevoking] = useState<TokenInfo | null>(null)
  // 만료일이 있는 것은 0.2.x 의 관리자 토큰뿐이다.
  const previous = tokens.data?.find((token) => token.expiresAt !== null)

  return (
    <>
      <PageHeader title={t('nav.tokens')} actions={<Button onClick={() => setIssuing(true)}>{t('tokens.new')}</Button>} />

      {/* 토큰마다 새로 그려 앞 토큰의 「복사했습니다」 가 새 토큰에 남지 않게 한다. */}
      {issued && <Secret key={issued.id} issued={issued} />}
      {previous && <PreviousNotice token={previous} />}

      {tokens.isPending && <Loading />}
      {tokens.isError && <LoadError message={errorText(tokens.error)} busy={tokens.isFetching} onRetry={() => void tokens.refetch()} />}
      {tokens.data &&
        (tokens.data.length === 0 ? <EmptyState title={t('tokens.empty')} /> : <TokenTable tokens={tokens.data} onRevoke={setRevoking} />)}

      {issuing && <IssueDialog onIssued={setIssued} onClose={() => setIssuing(false)} />}
      {revoking && <Revoke token={revoking} onClose={() => setRevoking(null)} />}
    </>
  )
}

const isExpired = (token: TokenInfo): boolean => token.expiresAt !== null && new Date(token.expiresAt) <= new Date()

/** 이전 관리자 토큰이 언제 끊기는지와, 아직 쓰는 곳이 있는지. */
function PreviousNotice({ token }: { token: TokenInfo }) {
  const { expiresAt, lastUsedAt } = token
  if (isExpired(token)) {
    return (
      <Alert color="warn" title={t('tokens.previousExpired')}>
        {t('tokens.previousExpiredBody')}
      </Alert>
    )
  }
  const used =
    lastUsedAt === null
      ? t('tokens.previousUnused')
      : isToday(lastUsedAt)
        ? t('tokens.previousUsedToday')
        : t('tokens.previousUsed', { when: formatWhen(lastUsedAt) })
  return (
    <Alert color="warn" title={t('tokens.previousExpires', { date: formatMonthDay(expiresAt!) })}>
      {used}
    </Alert>
  )
}

function IssueDialog({ onIssued, onClose }: { onIssued: (issued: Issued) => void; onClose: () => void }) {
  const queryClient = useQueryClient()
  const projects = useQuery({ queryKey: queryKeys.projects, queryFn: () => requestList<ProjectSummary>('/projects') })
  const [name, setName] = useState('')
  const [scope, setScope] = useState<Scope>('read')
  const [project, setProject] = useState('')
  const [missing, setMissing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const forAdmin = scope === 'admin'

  // useMutation 을 쓰지 않는다 — 변경 캐시가 답(평문)을 화면이 사라진 뒤에도 들고 있다.
  async function submit() {
    const trimmed = name.trim()
    setError(null)
    setMissing(trimmed === '')
    if (trimmed === '') return
    setBusy(true)
    try {
      const body = project === '' || forAdmin ? { name: trimmed, scope } : { name: trimmed, scope, project }
      onIssued(await request<Issued>('POST', '/tokens', { body }))
      void queryClient.invalidateQueries({ queryKey: queryKeys.tokens })
      onClose()
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }

  return (
    <FormDialog
      title={t('tokens.new')}
      submitLabel={t('tokens.issue')}
      busy={busy}
      error={error}
      onClose={onClose}
      onSubmit={() => void submit()}
    >
      <Field label={t('tokens.name')} isInvalid={missing} errorMessage={missing && <FieldError>{t('tokens.nameMissing')}</FieldError>}>
        <TextInput
          autoFocus
          value={name}
          maxLength={100}
          autoComplete="off"
          placeholder="bookshop CI"
          onChange={(e) => setName(e.target.value)}
          className="w-full"
        />
      </Field>
      <Field label={t('tokens.scope')} description={t(SCOPES[scope].hint)}>
        <NativeSelect value={scope} onChange={(e) => setScope(e.target.value as Scope)} className="w-full">
          {(Object.keys(SCOPES) as Scope[]).map((s) => (
            <option key={s} value={s}>
              {t(SCOPES[s].label)}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field
        label={t('tokens.project')}
        description={forAdmin && t('tokens.projectForAdmin')}
        isDisabled={forAdmin}
        isInvalid={projects.isError}
        errorMessage={projects.isError && t('tokens.projectsFailed', { message: errorText(projects.error) })}
      >
        <NativeSelect value={forAdmin ? '' : project} disabled={forAdmin} onChange={(e) => setProject(e.target.value)} className="w-full">
          <option value="">{t('tokens.allProjects')}</option>
          {projects.data?.map((p) => (
            <option key={p.name} value={p.name}>
              {p.name}
            </option>
          ))}
        </NativeSelect>
      </Field>
    </FormDialog>
  )
}

/** 방금 발급한 평문. 화면을 떠나면 사라지고 다시 볼 수 없다. */
function Secret({ issued }: { issued: Issued }) {
  const headingId = useId()
  return (
    <section aria-labelledby={headingId}>
      <Alert color="warn" title={<h2 id={headingId}>{t('tokens.once')}</h2>}>
        <div className="flex flex-col gap-3">
          <span className="wrap-anywhere">{issued.name}</span>
          <CopyField
            aria-label={t('tokens.secret')}
            value={issued.token}
            // 값 전체가 보여야 눈으로 맞춰 볼 수 있고, 복사가 막힌 브라우저에서 골라 갈 수 있다.
            rows={2}
            copyLabel={t('connect.copy')}
            copiedLabel={t('connect.copied')}
            // 복사했는지는 화면을 떠날 때까지 남는다. 잠깐 보이고 사라지면 복사했는지 몰라 토큰을 다시 발급하게 된다.
            copiedDuration={Infinity}
            failedLabel={t('tokens.copyFailed')}
          />
          <span>
            {t('tokens.ciBefore')}
            <Code size="sm">MINTAGE_TOKEN</Code>
            {t('tokens.ciAfter')}
          </span>
        </div>
      </Alert>
    </section>
  )
}

/** 권한과 그것이 미치는 프로젝트: `업로드, bookshop 프로젝트`. 모든 프로젝트면 권한만 적는다. */
function scopeText({ scope, project }: TokenInfo): string {
  const label = t(SCOPES[scope].label)
  return project === null ? label : t('tokens.scopeWithProject', { scope: label, project })
}

function TokenTable({ tokens, onRevoke }: { tokens: TokenInfo[]; onRevoke: (token: TokenInfo) => void }) {
  const expiry = (token: TokenInfo) =>
    token.expiresAt === null ? t('tokens.noExpiry') : isExpired(token) ? t('tokens.expired') : formatDate(token.expiresAt)
  return (
    // 표는 놓인 자리가 640px 보다 좁아야 접힌다. 접히지 않은 표에서도 폐기 단추가 밀려나지 않게 이름이 줄을 바꾼다.
    <Table aria-label={t('tokens.list')} narrow="stack">
      <TableHeader>
        <Column isRowHeader>{t('tokens.name')}</Column>
        <Column>{t('tokens.scope')}</Column>
        <Column>{t('tokens.lastUsed')}</Column>
        <Column>{t('tokens.expires')}</Column>
        <Column align="end">
          <span className="sr-only">{t('tokens.actions')}</span>
        </Column>
      </TableHeader>
      <TableBody>
        {tokens.map((token) => (
          <Row key={token.id} id={token.id}>
            <Cell className="min-w-[6em] wrap-anywhere xl:min-w-[16em]">{token.name}</Cell>
            <Cell className="min-w-[6em] wrap-anywhere">{scopeText(token)}</Cell>
            <Cell className="whitespace-nowrap">{token.lastUsedAt ? formatWhen(token.lastUsedAt) : t('tokens.neverUsed')}</Cell>
            <Cell className="whitespace-nowrap">{expiry(token)}</Cell>
            <Cell align="end" label="">
              <Button size="sm" color="danger" onClick={() => onRevoke(token)}>
                {t('tokens.revoke')}
              </Button>
            </Cell>
          </Row>
        ))}
      </TableBody>
    </Table>
  )
}

function Revoke({ token, onClose }: { token: TokenInfo; onClose: () => void }) {
  const queryClient = useQueryClient()
  return (
    <ConfirmDialog
      isOpen
      tone="danger"
      fallbackFocusRef={pageTitle}
      title={t('tokens.revokeTitle', { name: token.name })}
      description={t('tokens.revokeBody')}
      confirmLabel={t('tokens.revoke')}
      onConfirm={async () => {
        await request('DELETE', `/tokens/${seg(token.id)}`)
        await queryClient.invalidateQueries({ queryKey: queryKeys.tokens })
      }}
      errorMessage={errorText}
      onOpenChange={onClose}
    />
  )
}
