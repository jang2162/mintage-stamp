import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  Cell,
  Code,
  Column,
  ConfirmDialog,
  CopyField,
  EmptyState,
  Field,
  Heading,
  List,
  ListItem,
  NativeSelect,
  Row,
  Table,
  TableBody,
  TableHeader,
  TextInput,
} from '@develma/ui'
import type { ProjectSummary, TokenInfo } from '@mintage/core/light'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useState, type FormEvent } from 'react'

import { ApiRequestError, request } from '../api.ts'
import { FieldError, LoadError, Loading } from '../components/feedback.tsx'
import { Tag } from '../components/Tag.tsx'
import { formatTime } from '../format.ts'
import { PageHeader, pageTitle } from '../layout/PageHeader.tsx'
import { queryKeys, seg } from '../queries.ts'
import { t } from '../strings.ts'
import { useIsNarrow } from '../useIsNarrow.ts'

/** POST /tokens 의 답. token 은 평문이고 이때 한 번만 온다. */
type Issued = { id: string; name: string; scope: 'read' | 'push'; project: string | null; token: string }

// 발급 범위는 read·push 뿐이다. 관리 권한은 관리 토큰과 웹 세션만 가진다.
const SCOPES = ['read', 'push'] as const

function errorText(err: unknown): string {
  return err instanceof ApiRequestError ? err.message : t('error.network')
}

/** 토큰: 발급(평문은 한 번만), 목록, 폐기. */
export function Tokens() {
  const tokens = useQuery({ queryKey: queryKeys.tokens, queryFn: () => request<TokenInfo[]>('GET', '/tokens') })
  // 평문은 이 화면의 상태에만 둔다 — 질의·변경 캐시나 주소, 저장소에 두면 화면을 떠난 뒤에도 남는다.
  const [issued, setIssued] = useState<Issued | null>(null)
  const [revoking, setRevoking] = useState<TokenInfo | null>(null)

  return (
    <>
      <PageHeader title={t('nav.tokens')}>
        <p className="m-0 text-ui-muted">{t('tokens.intro')}</p>
      </PageHeader>

      <IssueForm onIssued={setIssued} />
      {/* 토큰마다 새로 그려 앞 토큰의 「복사했어요」 가 새 토큰에 남지 않게 한다. */}
      {issued && <Secret key={issued.id} issued={issued} />}

      {tokens.isPending && <Loading />}
      {tokens.isError && <LoadError message={errorText(tokens.error)} busy={tokens.isFetching} onRetry={() => void tokens.refetch()} />}
      {tokens.data &&
        (tokens.data.length === 0 ? <EmptyState title={t('tokens.empty')} /> : <TokenTable tokens={tokens.data} onRevoke={setRevoking} />)}

      {revoking && <Revoke token={revoking} onClose={() => setRevoking(null)} />}
    </>
  )
}

function IssueForm({ onIssued }: { onIssued: (issued: Issued) => void }) {
  const queryClient = useQueryClient()
  const projects = useQuery({ queryKey: queryKeys.projects, queryFn: () => request<ProjectSummary[]>('GET', '/projects') })
  const formId = useId()
  const [name, setName] = useState('')
  const [scope, setScope] = useState<(typeof SCOPES)[number]>('read')
  const [project, setProject] = useState('')
  const [missing, setMissing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // useMutation 을 쓰지 않는다 — 변경 캐시가 답(평문)을 화면이 사라진 뒤에도 들고 있다.
  async function submit(e: FormEvent) {
    e.preventDefault()
    const trimmed = name.trim()
    setError(null)
    setMissing(trimmed === '')
    if (trimmed === '') return
    setBusy(true)
    try {
      const body = project === '' ? { name: trimmed, scope } : { name: trimmed, scope, project }
      onIssued(await request<Issued>('POST', '/tokens', { body }))
      setName('')
      void queryClient.invalidateQueries({ queryKey: queryKeys.tokens })
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form aria-labelledby={formId} onSubmit={(e) => void submit(e)} noValidate>
      <Card>
        <CardHeader>
          <Heading level={2} size="title" id={formId}>
            {t('tokens.new')}
          </Heading>
        </CardHeader>
        <CardBody className="flex flex-col gap-4">
          <div className="flex flex-wrap items-start gap-4">
            <Field
              label={t('tokens.name')}
              className="min-w-0 flex-[1_1_200px]"
              isInvalid={missing}
              errorMessage={missing && <FieldError>{t('tokens.nameMissing')}</FieldError>}
            >
              <TextInput
                value={name}
                maxLength={100}
                autoComplete="off"
                placeholder="tote-notes CI"
                onChange={(e) => setName(e.target.value)}
                className="w-full"
              />
            </Field>
            <Field label={t('tokens.scope')} className="min-w-0 flex-[1_1_160px]">
              <NativeSelect value={scope} onChange={(e) => setScope(e.target.value as (typeof SCOPES)[number])} className="w-full">
                {SCOPES.map((s) => (
                  <option key={s} value={s}>
                    {t(s === 'read' ? 'tokens.scopeRead' : 'tokens.scopePush')}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field
              label={t('tokens.project')}
              className="min-w-0 flex-[1_1_160px]"
              isInvalid={projects.isError}
              errorMessage={projects.isError && t('tokens.projectsFailed', { message: errorText(projects.error) })}
            >
              <NativeSelect value={project} onChange={(e) => setProject(e.target.value)} className="w-full">
                <option value="">{t('tokens.allProjects')}</option>
                {projects.data?.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </div>
          {error && (
            <Alert color="danger" live="assertive">
              {error}
            </Alert>
          )}
          <Button type="submit" loading={busy} className="self-end">
            {t('tokens.issue')}
          </Button>
        </CardBody>
      </Card>
    </form>
  )
}

/** 방금 발급한 평문. 화면을 떠나면 사라지고 다시 볼 수 없다. */
function Secret({ issued }: { issued: Issued }) {
  const headingId = useId()
  return (
    <section aria-labelledby={headingId}>
      <Alert color="warn" title={<h2 id={headingId}>{t('tokens.once')}</h2>}>
        <div className="flex flex-col gap-3">
          <span>{t('tokens.issued', { name: issued.name })}</span>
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

function TokenTable({ tokens, onRevoke }: { tokens: TokenInfo[]; onRevoke: (token: TokenInfo) => void }) {
  const isNarrow = useIsNarrow()
  const scope = (token: TokenInfo) => <Tag tone={token.scope === 'read' ? 'none' : 'wait'}>{token.scope}</Tag>
  const lastUsed = (token: TokenInfo) => (token.lastUsedAt ? formatTime(token.lastUsedAt) : t('tokens.neverUsed'))
  const revoke = (token: TokenInfo) => (
    <Button size="sm" color="danger" onClick={() => onRevoke(token)}>
      {t('tokens.revoke')}
    </Button>
  )
  // TODO(develma-ui): 좁은 화면에서 줄마다 접히는 Table 이 생기면 지운다. 0.8.0 의 Table 은 옆으로 밀려 폐기 단추가 화면 밖에 있다.
  if (isNarrow) {
    return (
      <Card>
        <CardBody>
          <List aria-label={t('tokens.list')} wrap divider flush>
            {tokens.map((token) => (
              <ListItem
                key={token.id}
                title={
                  <span className="flex flex-wrap items-center gap-2">
                    {token.name} {scope(token)}
                  </span>
                }
                action={revoke(token)}
              >
                <span className="block">{token.project ?? t('tokens.allProjects')}</span>
                <span className="block">
                  {t('tokens.lastUsed')}: {lastUsed(token)}
                </span>
                <span className="block">
                  {t('tokens.created')}: {formatTime(token.createdAt)}
                </span>
              </ListItem>
            ))}
          </List>
        </CardBody>
      </Card>
    )
  }
  return (
    <Table aria-label={t('tokens.list')}>
      <TableHeader>
        <Column isRowHeader>{t('tokens.name')}</Column>
        <Column>{t('tokens.scope')}</Column>
        <Column>{t('tokens.project')}</Column>
        <Column>{t('tokens.lastUsed')}</Column>
        <Column>{t('tokens.created')}</Column>
        <Column align="end">
          <span className="sr-only">{t('tokens.actions')}</span>
        </Column>
      </TableHeader>
      <TableBody>
        {tokens.map((token) => (
          <Row key={token.id} id={token.id}>
            <Cell wide>{token.name}</Cell>
            <Cell>{scope(token)}</Cell>
            <Cell nowrap>{token.project ?? t('tokens.allProjects')}</Cell>
            <Cell nowrap>{lastUsed(token)}</Cell>
            <Cell nowrap>{formatTime(token.createdAt)}</Cell>
            <Cell align="end">{revoke(token)}</Cell>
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
      title={t('tokens.revokeTitle')}
      description={t('tokens.revokeBody', { name: token.name })}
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
