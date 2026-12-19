import type { ProjectSummary, TokenInfo } from '@mintage/core/light'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useState, type FormEvent } from 'react'

import { ApiRequestError, request } from '../api.ts'
import { Dialog } from '../components/Dialog.tsx'
import { Tag } from '../components/Tag.tsx'
import { formatTime } from '../format.ts'
import { queryKeys, seg } from '../queries.ts'
import { t } from '../strings.ts'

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
      <header className="flex flex-col gap-1.5">
        <h1 className="m-0 text-[26px] font-semibold">{t('nav.tokens')}</h1>
        <p className="m-0 text-muted">{t('tokens.intro')}</p>
      </header>

      <IssueForm onIssued={setIssued} />
      {/* 토큰마다 새로 그려 앞 토큰의 「복사했어요」 가 새 토큰에 남지 않게 한다. */}
      {issued && <Secret key={issued.id} issued={issued} />}

      {tokens.isPending && <p className="m-0 text-muted">{t('page.loading')}</p>}
      {tokens.isError && (
        <p role="alert" className="m-0 text-danger">
          {errorText(tokens.error)}
        </p>
      )}
      {tokens.data &&
        (tokens.data.length === 0 ? (
          <p className="m-0 text-muted">{t('tokens.empty')}</p>
        ) : (
          <TokenTable tokens={tokens.data} onRevoke={setRevoking} />
        ))}

      {revoking && <Revoke token={revoking} onClose={() => setRevoking(null)} />}
    </>
  )
}

function IssueForm({ onIssued }: { onIssued: (issued: Issued) => void }) {
  const queryClient = useQueryClient()
  const projects = useQuery({ queryKey: queryKeys.projects, queryFn: () => request<ProjectSummary[]>('GET', '/projects') })
  const formId = useId()
  const nameId = useId()
  const scopeId = useId()
  const projectId = useId()
  const [name, setName] = useState('')
  const [scope, setScope] = useState<(typeof SCOPES)[number]>('read')
  const [project, setProject] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // useMutation 을 쓰지 않는다 — 변경 캐시가 답(평문)을 화면이 사라진 뒤에도 들고 있다.
  async function submit(e: FormEvent) {
    e.preventDefault()
    const trimmed = name.trim()
    if (trimmed === '') return setError(t('tokens.nameMissing'))
    setBusy(true)
    setError(null)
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
    <form aria-labelledby={formId} onSubmit={(e) => void submit(e)} noValidate className="card flex flex-col gap-3 p-5">
      <h2 id={formId} className="m-0 text-base">
        {t('tokens.new')}
      </h2>
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex min-w-0 flex-[1_1_200px] flex-col gap-1.5">
          <label htmlFor={nameId} className="text-[13px] text-soft">
            {t('tokens.name')}
          </label>
          <input
            id={nameId}
            className="field"
            value={name}
            maxLength={100}
            autoComplete="off"
            placeholder="tote-notes CI"
            onChange={(e) => setName(e.target.value)}
            aria-invalid={error !== null && name.trim() === ''}
          />
        </div>
        <div className="flex min-w-0 flex-[1_1_160px] flex-col gap-1.5">
          <label htmlFor={scopeId} className="text-[13px] text-soft">
            {t('tokens.scope')}
          </label>
          <select id={scopeId} className="field" value={scope} onChange={(e) => setScope(e.target.value as (typeof SCOPES)[number])}>
            {SCOPES.map((s) => (
              <option key={s} value={s}>
                {t(s === 'read' ? 'tokens.scopeRead' : 'tokens.scopePush')}
              </option>
            ))}
          </select>
        </div>
        <div className="flex min-w-0 flex-[1_1_160px] flex-col gap-1.5">
          <label htmlFor={projectId} className="text-[13px] text-soft">
            {t('tokens.project')}
          </label>
          <select id={projectId} className="field" value={project} onChange={(e) => setProject(e.target.value)}>
            <option value="">{t('tokens.allProjects')}</option>
            {projects.data?.map((p) => (
              <option key={p.name} value={p.name}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? t('tokens.issuing') : t('tokens.issue')}
        </button>
      </div>
      {projects.isError && (
        <p className="m-0 text-[13px] text-danger">{t('tokens.projectsFailed', { message: errorText(projects.error) })}</p>
      )}
      {error && (
        <p role="alert" className="m-0 rounded-lg bg-danger-bg px-3 py-2 text-danger">
          {error}
        </p>
      )}
    </form>
  )
}

/** 방금 발급한 평문. 화면을 떠나면 사라지고 다시 볼 수 없다. */
function Secret({ issued }: { issued: Issued }) {
  const headingId = useId()
  const [copy, setCopy] = useState<'done' | 'failed' | null>(null)

  async function copySecret() {
    try {
      await navigator.clipboard.writeText(issued.token)
      setCopy('done')
    } catch {
      setCopy('failed')
    }
  }

  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col gap-2.5 rounded-[10px] border border-notice-line bg-notice-bg px-4 py-3.5"
    >
      <h2 id={headingId} className="m-0 text-sm font-semibold text-wait">
        {t('tokens.once')}
      </h2>
      <span className="text-[13px] text-soft">{t('tokens.issued', { name: issued.name })}</span>
      <div className="flex flex-wrap items-center gap-2.5">
        <code className="min-w-0 flex-[1_1_240px] rounded-lg border border-line bg-bg px-3 py-2.5 font-mono text-[13px] break-all select-all">
          {issued.token}
        </code>
        <button type="button" className="btn" onClick={() => void copySecret()}>
          {t('connect.copy')}
        </button>
      </div>
      <p aria-live="polite" className="m-0 text-[13px] text-muted">
        {copy === 'done' && t('connect.copied')}
        {copy === 'failed' && t('tokens.copyFailed')}
      </p>
      <p className="m-0 text-[13px] text-soft">
        {t('tokens.ciBefore')}
        <code className="font-mono text-link">MINTAGE_TOKEN</code>
        {t('tokens.ciAfter')}
      </p>
    </section>
  )
}

function TokenTable({ tokens, onRevoke }: { tokens: TokenInfo[]; onRevoke: (token: TokenInfo) => void }) {
  return (
    <div className="card relative overflow-x-auto">
      <table className="w-full border-collapse text-left text-[13px]">
        <thead className="text-muted">
          <tr>
            <th className="px-4 py-3 font-medium">{t('tokens.name')}</th>
            <th className="px-4 py-3 font-medium">{t('tokens.scope')}</th>
            <th className="px-4 py-3 font-medium">{t('tokens.project')}</th>
            <th className="px-4 py-3 font-medium">{t('tokens.lastUsed')}</th>
            <th className="px-4 py-3 font-medium">{t('tokens.created')}</th>
            <th className="px-4 py-3">
              <span className="sr-only">{t('tokens.actions')}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {tokens.map((token) => (
            <tr key={token.id} className="border-t border-divider">
              <td className="px-4 py-3">{token.name}</td>
              <td className="px-4 py-3">
                <Tag tone={token.scope === 'read' ? 'none' : 'wait'}>{token.scope}</Tag>
              </td>
              <td className="px-4 py-3 font-mono">{token.project ?? t('tokens.allProjects')}</td>
              <td className="px-4 py-3 text-muted">{token.lastUsedAt ? formatTime(token.lastUsedAt) : t('tokens.neverUsed')}</td>
              <td className="px-4 py-3 text-muted">{formatTime(token.createdAt)}</td>
              <td className="px-4 py-3 text-right">
                <button type="button" className="btn btn-danger" onClick={() => onRevoke(token)}>
                  {t('tokens.revoke')}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Revoke({ token, onClose }: { token: TokenInfo; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function revoke() {
    setBusy(true)
    setError(null)
    try {
      await request('DELETE', `/tokens/${seg(token.id)}`)
      await queryClient.invalidateQueries({ queryKey: queryKeys.tokens })
      onClose()
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }

  return (
    <Dialog title={t('tokens.revokeTitle')} onClose={onClose}>
      <p className="m-0 leading-relaxed">{t('tokens.revokeBody', { name: token.name })}</p>
      {error && (
        <p role="alert" className="m-0 rounded-lg bg-danger-bg px-3 py-2 text-danger">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2.5">
        <button type="button" className="btn" onClick={onClose}>
          {t('common.cancel')}
        </button>
        <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void revoke()}>
          {busy ? t('tokens.revoking') : t('tokens.revoke')}
        </button>
      </div>
    </Dialog>
  )
}
