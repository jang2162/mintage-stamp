import { Alert, Button, ConfirmDialog, Dialog, Heading, List, ListItem } from '@develma/ui'
import { useAuthRequest, useConfirmation, useEnrollment, useSecurity } from '@sillplate/auth/react'
import type { AuthError, SecurityOverview } from '@sillplate/auth/react'
import { useEffect, useId, useState, type ReactNode } from 'react'

import { ConfirmIdentity } from '../account/ConfirmIdentity.tsx'
import { TotpForm } from '../account/Enrollment.tsx'
import { RecoveryCodes } from '../account/RecoveryCodes.tsx'
import { onUnauthorized } from '../api.ts'
import { auth } from '../auth.ts'
import { LoadError, Loading } from '../components/feedback.tsx'
import { formatDate, formatWhen } from '../format.ts'
import { PageHeader } from '../layout/PageHeader.tsx'
import { t } from '../strings.ts'

type Passkey = SecurityOverview['passkeys'][number]
/** 되돌릴 수 없어 묻고 하는 일. */
type Asking = { kind: 'totp' } | { kind: 'codes' } | { kind: 'passkey'; passkey: Passkey }

/** 로그인한 사람의 인증 앱, 복구 코드, 패스키. */
export function Security() {
  const security = useSecurity({ client: auth })
  const { overview, error } = security
  useEffect(() => {
    if (error?.kind === 'unauthenticated') onUnauthorized()
  }, [error])
  return (
    <>
      <PageHeader title={t('security.title')} />
      {error && error.kind !== 'unauthenticated' && <LoadError message={error.message} onRetry={() => void security.reload()} />}
      {!overview && !error && <Loading />}
      {overview && <Settings overview={overview} reload={security.reload} />}
    </>
  )
}

function Settings({ overview, reload }: { overview: SecurityOverview; reload: () => Promise<void> }) {
  // 바꾸는 요청은 모두 이 client 로 보낸다. 로그인한 지 오래됐으면 본인 확인 창이 뜨고, 확인하면 하던 일이 이어진다.
  const confirmation = useConfirmation({ client: auth })
  const { client } = confirmation
  const enrollment = useEnrollment({
    methods: overview.addable,
    client,
    onDone: () => {
      enrollment.back()
      void reload()
    },
    onExpired: onUnauthorized,
  })
  const [asking, setAsking] = useState<Asking | null>(null)
  const [codes, setCodes] = useState<string[] | null>(null)
  const removeTotp = useAuthRequest(client.removeTotp, () => void reload())
  const removePasskey = useAuthRequest(client.removePasskey, () => void reload())
  const newCodes = useAuthRequest(client.newRecoveryCodes, (made) => {
    setCodes(made)
    void reload()
  })

  const { totp, passkeys, enabled, required, recoveryCodesLeft, addable } = overview
  const ways = passkeys.length + (totp ? 1 : 0)
  // 필수인 서버에서는 마지막 수단을 뺄 수 없다.
  const keepsLast = required && ways <= 1
  const busy = [removeTotp, removePasskey, newCodes, enrollment].some((request) => request.busy)
  // 그만둔 본인 확인은 오류로 보이지 않는다. 스스로 닫은 것이다.
  const problems = [removeTotp.error, removePasskey.error, newCodes.error, enrollment.step === 'choose' ? enrollment.error : null]
  const problem = problems.find((e): e is AuthError => e !== null && e.kind !== 'confirmation_required')
  useEffect(() => {
    if (problem?.kind === 'unauthenticated') onUnauthorized()
  }, [problem])

  const ask = (what: Asking) => {
    for (const request of [removeTotp, removePasskey, newCodes]) request.clear()
    setAsking(what)
  }
  const act = ({ kind, ...what }: Asking) => {
    setAsking(null)
    if (kind === 'totp') void removeTotp.submit()
    else if (kind === 'codes') void newCodes.submit()
    else void removePasskey.submit((what as { passkey: Passkey }).passkey.id)
  }

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      {problem && (
        <Alert color="danger" live="assertive">
          {problem.message}
        </Alert>
      )}
      <Section title={t('security.secondFactor')} note={keepsLast ? t('security.required') : undefined}>
        <ListItem
          title={t('totp.name')}
          action={
            <div className="flex flex-wrap gap-2">
              {addable.includes('totp') && (
                <Button size="sm" color="neutral" disabled={busy} onClick={() => void enrollment.startTotp()}>
                  {t(totp ? 'account.change' : 'common.register')}
                </Button>
              )}
              {totp && !keepsLast && (
                <Button size="sm" color="danger" disabled={busy} onClick={() => ask({ kind: 'totp' })}>
                  {t('security.turnOff')}
                </Button>
              )}
            </div>
          }
        >
          {totp ? t('security.added', { date: formatDate(totp.createdAt) }) : t('totp.hint')}
        </ListItem>
        {enabled && (
          <ListItem
            title={t('secondFactor.recoveryCode')}
            action={
              <Button size="sm" color="neutral" disabled={busy} onClick={() => ask({ kind: 'codes' })}>
                {t('security.reissue')}
              </Button>
            }
          >
            {t('security.codesLeft', { count: String(recoveryCodesLeft) })}
          </ListItem>
        )}
      </Section>
      {(passkeys.length > 0 || addable.includes('passkey')) && (
        <Section title={t('passkey.name')}>
          {passkeys.map((passkey) => (
            <ListItem
              key={passkey.id}
              title={passkey.name}
              action={
                !keepsLast && (
                  <Button
                    size="sm"
                    color="danger"
                    disabled={busy}
                    aria-label={t('passkey.remove', { name: passkey.name })}
                    onClick={() => ask({ kind: 'passkey', passkey })}
                  >
                    {t('common.delete')}
                  </Button>
                )
              }
            >
              {passkey.lastUsedAt
                ? t('security.lastUsed', { when: formatWhen(passkey.lastUsedAt) })
                : t('security.added', { date: formatDate(passkey.createdAt) })}
            </ListItem>
          ))}
          {addable.includes('passkey') && auth.supportsPasskeys() && (
            <ListItem
              title={t(passkeys.length > 0 ? 'passkey.another' : 'passkey.hint')}
              action={
                <Button size="sm" color="neutral" disabled={busy} onClick={() => void enrollment.addPasskey()}>
                  {t('passkey.add')}
                </Button>
              }
            />
          )}
        </Section>
      )}

      {/* 창 위에 창을 겹치지 않는다. 본인 확인이 먼저다. */}
      {confirmation.asking ? (
        <ConfirmIdentity confirmation={confirmation} overview={overview} />
      ) : asking ? (
        <ConfirmDialog
          isOpen
          onOpenChange={(open) => {
            if (!open) setAsking(null)
          }}
          onConfirm={() => act(asking)}
          {...question(asking, overview)}
        />
      ) : codes || enrollment.step === 'recovery_codes' ? (
        <Dialog
          isOpen
          title={t('codes.title')}
          footer={
            <Button
              onClick={() => {
                if (codes) setCodes(null)
                else enrollment.finish()
              }}
            >
              {t('common.done')}
            </Button>
          }
        >
          <div className="flex flex-col gap-4">
            <RecoveryCodes codes={codes ?? enrollment.recoveryCodes} />
          </div>
        </Dialog>
      ) : (
        enrollment.step === 'totp' && (
          <Dialog isOpen isDismissable title={t('totp.title')} onOpenChange={enrollment.back}>
            <TotpForm enrollment={enrollment} />
          </Dialog>
        )
      )}
    </div>
  )
}

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <Heading id={id} level={2} size="title">
        {title}
      </Heading>
      <div className="overflow-hidden rounded-md border border-ui-border bg-ui-card">
        <List divider wrap aria-labelledby={id}>
          {children}
        </List>
      </div>
      {note && <p className="m-0 text-sub text-ui-muted">{note}</p>}
    </section>
  )
}

/** 무엇이 사라지는지는 남는 수단에 따라 다르다. */
function question(asking: Asking, { enabled, totp, passkeys }: SecurityOverview) {
  if (asking.kind === 'codes') {
    return { title: t('security.askCodes'), description: t('security.askCodesBody'), confirmLabel: t('security.reissue') }
  }
  const left = passkeys.length + (totp ? 1 : 0) - 1
  const after = !enabled ? t('security.signedOut') : left > 0 ? t('security.staysOn') : t('security.turnsOff')
  return asking.kind === 'totp'
    ? { tone: 'danger' as const, title: t('security.askTotp'), description: after, confirmLabel: t('security.turnOff') }
    : {
        tone: 'danger' as const,
        title: t('security.askPasskey', { name: asking.passkey.name }),
        description: after,
        confirmLabel: t('common.delete'),
      }
}
