import { Button, Checkbox, CodeBlock, CopyButton, Field, Link, Text, TextInput } from '@develma/ui'
import {
  groupOutputsByProfile,
  profileAxes,
  resolveOutputPath,
  suggestOutputs,
  type ConfigResponse,
  type OutputInfo,
} from '@mintage/core/light'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useParams } from 'react-router'

import { request } from '../api.ts'
import { LoadError, Loading } from '../components/feedback.tsx'
import { Panel } from '../components/Panel.tsx'
import { PageHeader } from '../layout/PageHeader.tsx'
import { queryKeys, seg } from '../queries.ts'
import { t, type StringKey } from '../strings.ts'
import { useOutputs } from './Outputs.tsx'

type Row = { checked: boolean; path: string }

/**
 * 받을 경로 하나를 그 프로필의 산출물 전부에 대해 풀어 보고 첫 오류를 돌려준다. pull 이 쓰는 resolveOutputPath 그대로다.
 * 아직 파일이 없는 산출물은 형식으로 만든 이름으로 대신 풀어 본다 — 축·묶음 검사는 파일 이름과 무관하다.
 */
export function pathError(pattern: string, rows: OutputInfo[]): string | null {
  const axes = profileAxes(rows)
  for (const o of rows) {
    const files = o.files.length > 0 ? o.files : [{ name: o.format ? `${o.key.profile}.${o.format}` : o.key.profile }]
    for (const file of files) {
      const resolved = resolveOutputPath(pattern, file, o, axes)
      if ('error' in resolved) return resolved.error
    }
  }
  return null
}

/** 레포 연결: CLI 4단계와, init 과 같은 제안 경로로 mintage.json 을 만들어 복사·내려받기. */
export function Connect() {
  const p = useParams().p!
  const config = useQuery({
    queryKey: queryKeys.config(p),
    queryFn: () => request<ConfigResponse>('GET', `/projects/${seg(p)}/config`),
  })
  const outputs = useOutputs(p)
  const error = config.error ?? outputs.error

  return (
    <>
      <PageHeader project={p} title={t('nav.connect')}>
        <p className="m-0 text-ui-muted">
          {t('connect.intro')} <b className="text-ui-fg">{t('connect.noToken')}</b>
        </p>
      </PageHeader>

      {error && (
        <LoadError
          message={error.message}
          busy={config.isFetching || outputs.isFetching}
          onRetry={() => {
            if (config.isError) void config.refetch()
            if (outputs.isError) void outputs.refetch()
          }}
        />
      )}
      <div className="flex flex-wrap items-start gap-4">
        <CliSteps project={p} />
        {config.data && outputs.data ? (
          <RepoConfigForm project={p} profiles={Object.keys(config.data.config.profiles).sort()} outputs={outputs.data} />
        ) : (
          !error && <Loading />
        )}
      </div>
    </>
  )
}

const STEPS: { title: StringKey; hint?: StringKey; code: (origin: string, project: string) => string }[] = [
  { title: 'connect.step1', hint: 'connect.step1Hint', code: () => 'pnpm add -D <mintage-stamp 패키지 파일 경로>' },
  { title: 'connect.step2', hint: 'connect.step2Hint', code: (origin) => `pnpm exec mintage login --server ${origin}` },
  { title: 'connect.step3', hint: 'connect.step3Hint', code: (_, project) => `pnpm exec mintage init --project ${project}` },
  { title: 'connect.step4', hint: 'connect.step4Hint', code: () => 'pnpm exec mintage sync' },
]

const HALF = 'min-w-0 flex-[1_1_420px] max-sm:basis-full'

function CliSteps({ project }: { project: string }) {
  const origin = window.location.origin
  return (
    <Panel title={t('connect.cli')} className={HALF} bodyClassName="flex flex-col gap-4">
      <ol className="m-0 flex list-none flex-col gap-4 p-0">
        {STEPS.map((s, i) => (
          <li key={s.title} className="flex gap-3">
            <span
              aria-hidden="true"
              className="flex size-7 shrink-0 items-center justify-center rounded-full bg-ui-accent-soft text-sub font-semibold text-ui-accent-text"
            >
              {i + 1}
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <Text weight="medium">{t(s.title)}</Text>
              {/* 좁은 화면에서 명령이 옆으로 밀리므로 키보드로도 닿게 한다. */}
              <CodeBlock tabIndex={0}>{s.code(origin, project)}</CodeBlock>
              {s.hint && (
                <Text size="sm" color="muted">
                  {t(s.hint)}
                  {s.title === 'connect.step2' && (
                    <>
                      {' '}
                      <Link href="/tokens">{t('connect.issueToken')}</Link>
                    </>
                  )}
                </Text>
              )}
            </div>
          </li>
        ))}
      </ol>
      <div className="flex flex-col gap-1.5 border-t border-ui-border pt-4">
        <Text weight="medium">{t('connect.ci')}</Text>
        <Text size="sm" color="muted">
          {t('connect.ciHint')}
        </Text>
        <CodeBlock tabIndex={0}>{'MINTAGE_TOKEN=${{ secrets.MINTAGE_TOKEN }} pnpm exec mintage pull'}</CodeBlock>
      </div>
    </Panel>
  )
}

function RepoConfigForm({ project, profiles, outputs }: { project: string; profiles: string[]; outputs: OutputInfo[] }) {
  const groups = groupOutputsByProfile(outputs)
  // 처음 값은 init 과 같은 제안이다. 제안이 없는 프로필(산출물이 아직 없음)은 고를 수 없다.
  const [suggested] = useState(() => suggestOutputs(outputs))
  const [rows, setRows] = useState<Record<string, Row>>(() =>
    Object.fromEntries(Object.entries(suggested).map(([profile, path]) => [profile, { checked: true, path }])),
  )

  const errors: Record<string, string | null> = Object.fromEntries(
    Object.entries(rows).map(([profile, row]) => [profile, row.checked ? pathError(row.path, groups.get(profile) ?? []) : null]),
  )
  const blocked = Object.values(errors).some((e) => e !== null)
  const chosen = Object.fromEntries(
    Object.keys(rows)
      .sort()
      .filter((profile) => rows[profile]!.checked)
      .map((profile) => [profile, rows[profile]!.path]),
  )
  const json = `${JSON.stringify({ server: window.location.origin, project, sources: {}, outputs: chosen }, null, 2)}\n`

  const update = (profile: string, next: Partial<Row>) => {
    setRows((current) => ({ ...current, [profile]: { ...current[profile]!, ...next } }))
  }

  function download() {
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'mintage.json'
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <Panel title={t('connect.preview')} className={HALF} bodyClassName="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline gap-x-2.5">
        <Text weight="medium">{t('connect.profiles')}</Text>
        <Text size="sm" color="muted">
          {t('connect.profilesHint')}
        </Text>
      </div>
      {profiles.length === 0 ? (
        <p className="m-0 text-ui-muted">{t('connect.noProfiles')}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {profiles.map((profile) => (
            <ProfileRow
              key={profile}
              profile={profile}
              row={rows[profile]}
              error={errors[profile] ?? null}
              onChange={(next) => update(profile, next)}
            />
          ))}
        </ul>
      )}
      <Text size="sm" color="muted">
        {t('connect.rules')}
      </Text>
      <CodeBlock data-testid="mintage-json" tabIndex={0}>
        {json}
      </CodeBlock>
      {blocked && (
        <Text size="sm" color="danger">
          {t('connect.fixErrors')}
        </Text>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <CopyButton
          // 내용이 바뀌면 새로 그려, 앞 내용의 「복사했어요」 가 새 내용에 남지 않게 한다.
          key={json}
          value={json}
          disabled={blocked}
          label={t('connect.copy')}
          copiedLabel={t('connect.copied')}
          copiedDuration={Infinity}
          failedLabel={t('connect.copyFailed')}
        />
        <Button color="neutral" disabled={blocked} onClick={download}>
          {t('connect.download')}
        </Button>
      </div>
    </Panel>
  )
}

function ProfileRow({
  profile,
  row,
  error,
  onChange,
}: {
  profile: string
  row: Row | undefined
  error: string | null
  onChange: (next: Partial<Row>) => void
}) {
  return (
    <li className="grid grid-cols-1 items-start gap-x-3 gap-y-1 sm:grid-cols-[minmax(0,0.9fr)_minmax(0,2fr)]">
      <Checkbox isSelected={row?.checked ?? false} isDisabled={!row} onChange={(checked) => onChange({ checked })}>
        <span className="font-mono wrap-anywhere">{profile}</span>
      </Checkbox>
      {row ? (
        <Field
          isInvalid={error !== null}
          // 규칙은 core 가 정하므로 그 메시지를 자세한 내용으로 그대로 두고, 앞에 한국어 안내를 붙인다.
          errorMessage={
            error !== null && (
              <>
                {t('connect.pathInvalid')}
                <span className="block font-mono wrap-anywhere">{error}</span>
              </>
            )
          }
        >
          <TextInput
            aria-label={t('connect.pathFor', { profile })}
            value={row.path}
            disabled={!row.checked}
            onChange={(e) => onChange({ path: e.target.value })}
            className="w-full"
          />
        </Field>
      ) : (
        <Text size="sm" color="muted" className="sm:mt-3">
          {t('connect.noOutputs')}
        </Text>
      )}
    </li>
  )
}
