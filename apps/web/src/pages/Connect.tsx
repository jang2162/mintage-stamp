import {
  groupOutputsByProfile,
  profileAxes,
  resolveOutputPath,
  suggestOutputs,
  type ConfigResponse,
  type OutputInfo,
} from '@mintage/core/light'
import { useQuery } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { Link, useParams } from 'react-router'

import { request } from '../api.ts'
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
      <header className="flex flex-col gap-1.5">
        <div className="text-[13px] text-muted">
          <Link to="/">{t('overview.breadcrumb')}</Link> /{' '}
          <Link to={`/p/${seg(p)}`} className="font-mono">
            {p}
          </Link>
        </div>
        <h1 className="m-0 text-[26px] font-semibold">{t('nav.connect')}</h1>
        <p className="m-0 text-muted">
          {t('connect.intro')} <b className="text-fg">{t('connect.noToken')}</b>
        </p>
      </header>

      <div className="flex flex-wrap items-start gap-4">
        <CliSteps project={p} />
        {error ? (
          <p role="alert" className="m-0 text-danger">
            {error.message}
          </p>
        ) : config.data && outputs.data ? (
          <RepoConfigForm project={p} profiles={Object.keys(config.data.config.profiles).sort()} outputs={outputs.data} />
        ) : (
          <p className="m-0 text-muted">{t('page.loading')}</p>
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

const CODE = 'm-0 overflow-x-auto rounded-lg border border-line bg-code px-3 py-2.5 font-mono text-[13px] whitespace-pre'

function CliSteps({ project }: { project: string }) {
  const headingId = useId()
  const origin = window.location.origin
  return (
    <section aria-labelledby={headingId} className="card box-border flex min-w-0 flex-[1_1_420px] flex-col gap-4 p-5">
      <h2 id={headingId} className="m-0 text-base">
        {t('connect.cli')}
      </h2>
      <ol className="m-0 flex list-none flex-col gap-4 p-0">
        {STEPS.map((s, i) => (
          <li key={s.title} className="flex gap-3.5">
            <span
              aria-hidden="true"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-[13px] font-semibold text-link"
            >
              {i + 1}
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <span className="font-medium">{t(s.title)}</span>
              <pre className={CODE}>{s.code(origin, project)}</pre>
              {s.hint && (
                <span className="text-[13px] text-muted">
                  {t(s.hint)}
                  {s.title === 'connect.step2' && (
                    <>
                      {' '}
                      <Link to="/tokens">{t('connect.issueToken')}</Link>
                    </>
                  )}
                </span>
              )}
            </div>
          </li>
        ))}
      </ol>
      <div className="flex flex-col gap-1.5 border-t border-divider pt-4">
        <span className="font-medium">{t('connect.ci')}</span>
        <span className="text-[13px] text-muted">{t('connect.ciHint')}</span>
        <pre className={CODE}>{'MINTAGE_TOKEN=${{ secrets.MINTAGE_TOKEN }} pnpm exec mintage pull'}</pre>
      </div>
    </section>
  )
}

function RepoConfigForm({ project, profiles, outputs }: { project: string; profiles: string[]; outputs: OutputInfo[] }) {
  const headingId = useId()
  const groups = groupOutputsByProfile(outputs)
  // 처음 값은 init 과 같은 제안이다. 제안이 없는 프로필(산출물이 아직 없음)은 고를 수 없다.
  const [suggested] = useState(() => suggestOutputs(outputs))
  const [rows, setRows] = useState<Record<string, Row>>(() =>
    Object.fromEntries(Object.entries(suggested).map(([profile, path]) => [profile, { checked: true, path }])),
  )
  const [copy, setCopy] = useState<'ok' | 'fail' | null>(null)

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
    setCopy(null)
    setRows((current) => ({ ...current, [profile]: { ...current[profile]!, ...next } }))
  }

  function copyJson() {
    navigator.clipboard.writeText(json).then(
      () => setCopy('ok'),
      () => setCopy('fail'),
    )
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
    <section aria-labelledby={headingId} className="card box-border flex min-w-0 flex-[1_1_420px] flex-col gap-3.5 p-5">
      <h2 id={headingId} className="m-0 text-base">
        {t('connect.preview')}
      </h2>
      <div className="flex flex-wrap items-baseline gap-x-2.5">
        <span className="font-medium">{t('connect.profiles')}</span>
        <span className="text-[13px] text-muted">{t('connect.profilesHint')}</span>
      </div>
      {profiles.length === 0 ? (
        <p className="m-0 text-muted">{t('connect.noProfiles')}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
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
      <p className="m-0 text-[13px] text-muted">{t('connect.rules')}</p>
      <pre data-testid="mintage-json" className={CODE}>
        {json}
      </pre>
      {blocked && <p className="m-0 text-[13px] text-danger">{t('connect.fixErrors')}</p>}
      <div className="flex flex-wrap items-center gap-2.5">
        <button type="button" className="btn btn-primary" disabled={blocked} onClick={copyJson}>
          {t('connect.copy')}
        </button>
        <button type="button" className="btn" disabled={blocked} onClick={download}>
          {t('connect.download')}
        </button>
        <span aria-live="polite" className={`text-[13px] ${copy === 'fail' ? 'text-danger' : 'text-muted'}`}>
          {copy === 'ok' && t('connect.copied')}
          {copy === 'fail' && t('connect.copyFailed')}
        </span>
      </div>
    </section>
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
  const checkId = useId()
  const errorId = useId()
  return (
    <li className="grid grid-cols-[24px_minmax(0,0.9fr)_minmax(0,2fr)] items-start gap-2.5">
      <input
        id={checkId}
        type="checkbox"
        className="mt-3 h-4 w-4 accent-accent"
        checked={row?.checked ?? false}
        disabled={!row}
        onChange={(e) => onChange({ checked: e.target.checked })}
      />
      <label htmlFor={checkId} className="mt-2.5 font-mono break-all">
        {profile}
      </label>
      {row ? (
        <div className="flex min-w-0 flex-col gap-1">
          <input
            className="field min-w-0 py-2 font-mono text-[13px]"
            aria-label={t('connect.pathFor', { profile })}
            value={row.path}
            disabled={!row.checked}
            onChange={(e) => onChange({ path: e.target.value })}
            aria-invalid={error !== null}
            aria-describedby={error !== null ? errorId : undefined}
          />
          {error !== null && (
            // 규칙은 core 가 정하므로 그 메시지를 자세한 내용으로 그대로 두고, 앞에 한국어 안내를 붙인다.
            <div id={errorId} className="flex flex-col gap-0.5 text-danger">
              <span className="text-[13px]">{t('connect.pathInvalid')}</span>
              <span className="font-mono text-xs break-all opacity-80">{error}</span>
            </div>
          )}
        </div>
      ) : (
        <span className="mt-2.5 text-[13px] text-muted">{t('connect.noOutputs')}</span>
      )}
    </li>
  )
}
