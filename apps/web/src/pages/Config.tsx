import {
  LOCALE_PATTERN,
  SLOT_PATTERN,
  type ConfigIssue,
  type ConfigResponse,
  type ConfigSaveResponse,
  type PresetInfo,
  type TemplateInfo,
} from '@mintage/core/light'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useState, type FormEvent } from 'react'
import { useParams } from 'react-router'

import { ApiRequestError, request, requestWithEtag } from '../api.ts'
import { Dialog } from '../components/Dialog.tsx'
import { Tag } from '../components/Tag.tsx'
import { applyProfileEdit, changeLines, isObject, profilesOf, removeProfile, renameProfile, setLocales } from '../config/edit.ts'
import { formatJson, JsonEditor, parseJson } from '../config/JsonEditor.tsx'
import { Issues, ProfileForm } from '../config/ProfileForm.tsx'
import { Versions } from '../config/Versions.tsx'
import { queryKeys, seg } from '../queries.ts'
import { t } from '../strings.ts'

type Loaded = { data: ConfigResponse; etag: string }

/** 고치고 있는 문서와 그 문서가 바탕으로 삼은 판. 저장은 이 판의 ETag 를 If-Match 로 보낸다. */
type Draft = { doc: unknown; base: Loaded }

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])

function under(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}.`)
}

function errorText(err: unknown): string {
  return err instanceof ApiRequestError ? err.message : t('error.network')
}

/** 설정 · 프로필: 언어, 프로필 폼 또는 JSON 보기, 저장(If-Match), 판 충돌 처리, 판 이력과 되돌리기. */
export function Config() {
  const p = useParams().p!
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState<Draft | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [jsonText, setJsonText] = useState<string | null>(null)
  const [issues, setIssues] = useState<ConfigIssue[]>([])
  const [conflict, setConflict] = useState<number | null>(null)
  const [comparing, setComparing] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [dialog, setDialog] = useState<'add' | 'rename' | null>(null)

  const config = useQuery({
    queryKey: queryKeys.configWithEtag(p),
    queryFn: async (): Promise<Loaded> => {
      const { data, etag } = await requestWithEtag<ConfigResponse>(`/projects/${seg(p)}/config`)
      // 판 0(아직 저장한 적 없음)에는 ETag 가 없다. 서버는 그때 If-Match "v0" 을 받는다.
      return { data, etag: etag ?? `"v${data.version}"` }
    },
  })
  const presets = useQuery({ queryKey: queryKeys.presets, queryFn: () => request<PresetInfo[]>('GET', '/presets') })
  const templates = useQuery({
    queryKey: queryKeys.templates(p),
    queryFn: () => request<TemplateInfo[]>('GET', `/projects/${seg(p)}/templates`),
  })

  const server = config.data
  const base = draft?.base ?? server
  const doc = draft?.doc ?? server?.data.config
  const changes = base && doc !== undefined ? changeLines(base.data.config, doc) : []
  const dirty = draft !== null && formatJson(draft.doc) !== formatJson(draft.base.data.config)
  const jsonError = jsonText !== null && !parseJson(jsonText).ok

  function edit(next: unknown) {
    if (!base) return
    setDraft({ doc: next, base })
    setNotice(null)
  }

  function onJsonChange(text: string) {
    setJsonText(text)
    const parsed = parseJson(text)
    if (parsed.ok) edit(parsed.value)
  }

  function invalidate() {
    void queryClient.invalidateQueries({ queryKey: queryKeys.config(p) })
    void queryClient.invalidateQueries({ queryKey: queryKeys.configWithEtag(p) })
    // 판 이력·개요의 판 번호·산출물 수도 바뀐다.
    void queryClient.invalidateQueries({ queryKey: queryKeys.projects })
  }

  function settle() {
    setDraft(null)
    setJsonText(null)
    setIssues([])
    setConflict(null)
    setComparing(false)
  }

  const save = useMutation({
    mutationFn: ({ body, etag }: { body: unknown; etag: string }) =>
      request<ConfigSaveResponse>('PUT', `/projects/${seg(p)}/config`, { body, headers: { 'If-Match': etag } }),
    onSuccess: (res, { body }) => {
      // 다시 불러오는 동안 옛 판이 비치지 않게 방금 저장한 문서를 새 판으로 먼저 넣어 둔다.
      queryClient.setQueryData<Loaded>(queryKeys.configWithEtag(p), {
        data: { version: res.version, config: body as ConfigResponse['config'] },
        etag: `"v${res.version}"`,
      })
      settle()
      setNotice(t('config.saved', { v: res.version, queued: res.queued, unchanged: res.unchanged, failed: res.failed }))
      invalidate()
    },
    onError: (err) => {
      if (!(err instanceof ApiRequestError)) return
      if (err.status === 412) {
        setConflict(typeof err.body.version === 'number' ? err.body.version : null)
        setComparing(false)
      }
      if (err.status === 422) setIssues(err.body.error.issues ?? [])
    },
  })

  async function reload() {
    // 실패하면 비교를 열지 않는다 — 옛 서버 판을 「다시 불러온 판」으로 보이면 안 된다. 오류는 배너가 알린다.
    const result = await config.refetch()
    if (result.isSuccess) setComparing(true)
  }

  function retry() {
    if (config.isError) void config.refetch()
    if (presets.isError) void presets.refetch()
    if (templates.isError) void templates.refetch()
  }

  /** 내 문서를 지금 서버 판 위에 놓는다 — 다음 저장은 그 판을 If-Match 로 보내고 서버 판에만 있던 변경은 덮어쓴다. */
  function keepMine() {
    if (!server || !draft) return
    setDraft({ doc: draft.doc, base: server })
    setConflict(null)
    setComparing(false)
  }

  const error = config.error ?? presets.error ?? templates.error
  const loaded = server !== undefined && presets.data !== undefined && templates.data !== undefined
  // 전체 화면 오류는 처음 불러오기에만 쓴다. 한 번 불러온 뒤의 실패(다시 불러오기 등)는 배너로만 알리고
  // 폼·JSON 보기·초안을 그대로 둔다 — 화면을 갈아엎으면 저장하지 않은 변경이 사라진다.
  if (error && !loaded) {
    return (
      <p role="alert" className="m-0 text-danger">
        {error.message}
      </p>
    )
  }
  if (!server || !base || doc === undefined || !presets.data || !templates.data) {
    return <p className="m-0 text-muted">{t('page.loading')}</p>
  }

  const profiles = profilesOf(doc)
  const names = Object.keys(profiles)
  const current = selected !== null && selected in profiles ? selected : (names[0] ?? null)
  const locales = strings(isObject(doc) ? doc.locales : undefined)
  const defaultLocale = isObject(doc) && typeof doc.defaultLocale === 'string' ? doc.defaultLocale : ''

  const profileIssues = (name: string) =>
    issues
      .filter((i) => under(i.path, `profiles.${name}`))
      .map((i) => ({ ...i, path: i.path === `profiles.${name}` ? '' : i.path.slice(`profiles.${name}.`.length) }))
  const placed = (i: ConfigIssue) =>
    under(i.path, 'locales') || under(i.path, 'defaultLocale') || names.some((n) => under(i.path, `profiles.${n}`))
  // 폼 보기에서는 칸 옆에 붙지 못한 것만, JSON 보기에서는 전부 위에 모아 보인다.
  const listedIssues = jsonText !== null ? issues : issues.filter((i) => !placed(i))

  const saveError = save.error instanceof ApiRequestError && (save.error.status === 412 || save.error.status === 422) ? null : save.error

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="font-mono text-[13px] text-muted">{p}</div>
          <h1 className="mt-1.5 mb-0 text-[26px] font-semibold">{t('nav.config')}</h1>
          <p className="mt-1.5 mb-0 text-muted">{t('config.current', { v: server.data.version })}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {dirty && <Tag tone="wait">{t('config.dirty', { n: Math.max(changes.length, 1) })}</Tag>}
          {draft && (
            <button type="button" className="btn" onClick={settle}>
              {t('config.discard')}
            </button>
          )}
          <button
            type="button"
            className="btn"
            disabled={jsonError}
            onClick={() => setJsonText(jsonText === null ? formatJson(doc) : null)}
          >
            {jsonText === null ? t('config.showJson') : t('config.showForm')}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!dirty || jsonError || save.isPending}
            onClick={() => save.mutate({ body: doc, etag: base.etag })}
          >
            {save.isPending ? t('config.saving') : t('config.save', { v: base.data.version + 1 })}
          </button>
        </div>
      </header>

      {notice && (
        <p role="status" className="m-0 rounded-lg bg-ok-bg px-3 py-2 text-link">
          {notice}
        </p>
      )}

      {conflict !== null && (
        <div
          role="alert"
          aria-label={t('config.conflictLabel')}
          className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[#b45309] bg-[#451a03] px-4 py-3 text-[13px] text-wait"
        >
          <span>{t('config.conflict', { v: conflict })}</span>
          <button type="button" className="btn" onClick={() => void reload()} disabled={config.isFetching}>
            {t('config.reload')}
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          aria-label={t('config.loadFailedLabel')}
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-danger-bg px-4 py-3 text-[13px] text-danger"
        >
          <span>{t('config.loadFailed', { message: errorText(error) })}</span>
          <button type="button" className="btn" onClick={retry} disabled={config.isFetching}>
            {t('config.retry')}
          </button>
        </div>
      )}

      {comparing && draft && <Compare server={server} mine={draft.doc} onKeepMine={keepMine} onUseServer={settle} />}

      {saveError && (
        <p role="alert" className="m-0 rounded-lg bg-danger-bg px-3 py-2 text-danger">
          {errorText(saveError)}
        </p>
      )}
      {listedIssues.length > 0 && (
        <div role="alert" className="flex flex-col gap-1 rounded-lg bg-danger-bg px-3 py-2 text-danger">
          <span className="font-medium">{t('config.issues')}</span>
          <ul className="m-0 flex list-none flex-col gap-0.5 p-0 text-[13px]">
            {listedIssues.map((i, n) => (
              <li key={n}>
                <span className="font-mono">{i.path || '/'}</span> — {i.message}
              </li>
            ))}
          </ul>
        </div>
      )}

      {jsonText === null && (
        <LocalesCard
          locales={locales}
          defaultLocale={defaultLocale}
          localeIssues={issues.filter((i) => under(i.path, 'locales')).map((i) => i.message)}
          defaultIssues={issues.filter((i) => under(i.path, 'defaultLocale')).map((i) => i.message)}
          onChange={(next, def) => edit(setLocales(doc, next, def))}
        />
      )}

      <div className="flex flex-wrap items-start gap-5">
        {jsonText === null ? (
          <>
            <section aria-label={t('config.profiles')} className="card box-border flex min-w-0 flex-[1_1_200px] flex-col gap-1 p-3.5">
              <div className="flex items-center justify-between px-2 pt-1 pb-2.5">
                <h2 className="m-0 text-sm">{t('config.profilesTitle')}</h2>
                <button type="button" className="btn min-h-[36px] px-2.5" onClick={() => setDialog('add')}>
                  {t('config.addProfile')}
                </button>
              </div>
              {names.length === 0 && <p className="m-0 px-2 text-muted">{t('config.noProfiles')}</p>}
              {names.map((name) => {
                const bad = profileIssues(name).length > 0
                return (
                  <button
                    key={name}
                    type="button"
                    aria-pressed={name === current}
                    onClick={() => setSelected(name)}
                    className={`nav-link cursor-pointer justify-between border-0 bg-transparent text-left font-[inherit] ${name === current ? 'bg-panel text-fg shadow-[inset_0_0_0_1px_var(--color-line)]' : ''}`}
                  >
                    <span className="font-mono break-all">{name}</span>
                    {bad && <Tag tone="bad">{t('config.hasIssue')}</Tag>}
                  </button>
                )
              })}
            </section>
            {current !== null ? (
              <ProfileForm
                key={current}
                project={p}
                name={current}
                profile={profiles[current]}
                presets={presets.data}
                templates={templates.data}
                projectLocales={locales}
                issues={profileIssues(current)}
                onPatch={(patch) => edit(applyProfileEdit(doc, current, patch))}
                onRename={() => setDialog('rename')}
                onRemove={() => edit(removeProfile(doc, current))}
              />
            ) : (
              <p className="card m-0 box-border flex-[4_1_560px] p-[22px] text-muted">{t('config.pickProfile')}</p>
            )}
          </>
        ) : (
          <JsonEditor text={jsonText} onChange={onJsonChange} />
        )}

        <aside
          aria-label={t('config.changes', { v: base.data.version })}
          className="card box-border flex min-w-0 flex-[2_1_260px] flex-col gap-3 p-[18px]"
        >
          <h2 className="m-0 text-sm">{t('config.changes', { v: base.data.version })}</h2>
          {changes.length === 0 ? (
            <p className="m-0 text-[13px] text-muted">{t('config.noChanges')}</p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0 font-mono text-xs">
              {changes.map((line) => (
                <li key={line} className={line.startsWith('+') ? 'text-link' : line.startsWith('-') ? 'text-danger' : 'text-wait'}>
                  {line}
                </li>
              ))}
            </ul>
          )}
          <Versions
            project={p}
            current={server.data.version}
            currentEtag={server.etag}
            blocked={draft !== null}
            onReverted={(res, from) => {
              settle()
              setNotice(t('config.reverted', { from, v: res.version, queued: res.queued }))
              invalidate()
            }}
          />
        </aside>
      </div>

      {dialog === 'add' && (
        <ProfileNameDialog
          title={t('profile.add')}
          submitLabel={t('profile.create')}
          taken={names}
          presets={presets.data}
          onClose={() => setDialog(null)}
          onSubmit={(name, preset) => {
            edit(applyProfileEdit(doc, name, { preset }))
            setSelected(name)
            setDialog(null)
          }}
        />
      )}
      {dialog === 'rename' && current !== null && (
        <ProfileNameDialog
          title={t('profile.rename')}
          submitLabel={t('profile.rename')}
          initial={current}
          taken={names.filter((n) => n !== current)}
          onClose={() => setDialog(null)}
          onSubmit={(name) => {
            edit(renameProfile(doc, current, name))
            setSelected(name)
            setDialog(null)
          }}
        />
      )}
    </>
  )
}

/** 412 뒤: 다시 불러온 서버 판과 내 문서를 나란히 본다. */
function Compare({
  server,
  mine,
  onKeepMine,
  onUseServer,
}: {
  server: Loaded
  mine: unknown
  onKeepMine: () => void
  onUseServer: () => void
}) {
  const v = server.data.version
  return (
    <section aria-label={t('config.compare')} className="card box-border flex flex-col gap-3 p-5">
      <h2 className="m-0 text-sm">{t('config.compare')}</h2>
      <p className="m-0 text-[13px] leading-relaxed text-muted">{t('config.keepMineHint', { v })}</p>
      <div className="flex flex-wrap gap-4">
        <JsonPane label={t('config.serverDoc', { v })} doc={server.data.config} />
        <JsonPane label={t('config.myDoc')} doc={mine} />
      </div>
      <div className="flex flex-wrap justify-end gap-2.5">
        <button type="button" className="btn" onClick={onUseServer}>
          {t('config.useServer')}
        </button>
        <button type="button" className="btn btn-primary" onClick={onKeepMine}>
          {t('config.keepMine')}
        </button>
      </div>
    </section>
  )
}

function JsonPane({ label, doc }: { label: string; doc: unknown }) {
  const id = useId()
  return (
    <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-1.5">
      <span id={id} className="text-[13px] text-soft">
        {label}
      </span>
      <pre
        aria-labelledby={id}
        // 스크롤되는 영역이라 키보드로도 닿게 한다.
        tabIndex={0}
        className="m-0 max-h-[360px] overflow-auto rounded-lg border border-line bg-bg p-3 font-mono text-xs leading-relaxed"
      >
        {formatJson(doc)}
      </pre>
    </div>
  )
}

function LocalesCard(props: {
  locales: string[]
  defaultLocale: string
  localeIssues: string[]
  defaultIssues: string[]
  onChange: (locales: string[], defaultLocale: string) => void
}) {
  const { locales, defaultLocale, localeIssues, defaultIssues, onChange } = props
  const [adding, setAdding] = useState('')
  const [invalid, setInvalid] = useState<string | null>(null)
  const selectId = useId()
  const inputId = useId()

  function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const code = adding.trim()
    if (!LOCALE_PATTERN.test(code)) return setInvalid(t('config.localeInvalid'))
    if (locales.includes(code)) return setInvalid(t('config.localeExists'))
    setInvalid(null)
    setAdding('')
    onChange([...locales, code], defaultLocale || code)
  }

  function remove(code: string) {
    const next = locales.filter((l) => l !== code)
    onChange(next, code === defaultLocale ? (next[0] ?? '') : defaultLocale)
  }

  return (
    <section aria-label={t('config.localesTitle')} className="card box-border flex flex-wrap items-start gap-6 p-5">
      <div className="flex min-w-0 flex-col gap-2">
        <span className="text-[13px] text-soft">{t('config.localesTitle')}</span>
        <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
          {locales.map((l) => (
            <li key={l} className="flex h-8 items-center gap-1.5 rounded-full border border-line-strong pr-1 pl-3 text-[13px]">
              <span className="font-mono">{l}</span>
              <button
                type="button"
                aria-label={t('config.removeLocale', { locale: l })}
                // 언어는 하나 이상이어야 한다.
                disabled={locales.length === 1}
                onClick={() => remove(l)}
                className="h-7 w-7 cursor-pointer rounded-full border-0 bg-transparent text-muted disabled:cursor-default disabled:opacity-40"
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
        <form className="flex flex-wrap items-center gap-2" noValidate onSubmit={add}>
          <label htmlFor={inputId} className="sr-only">
            {t('config.newLocale')}
          </label>
          <input
            id={inputId}
            value={adding}
            onChange={(e) => setAdding(e.target.value)}
            placeholder="ja"
            spellCheck={false}
            autoComplete="off"
            aria-invalid={invalid ? true : undefined}
            className="field w-[110px] py-1.5 font-mono"
          />
          <button type="submit" className="btn min-h-[36px] px-3 text-link">
            {t('config.addLocale')}
          </button>
        </form>
        {invalid && (
          <p role="alert" className="m-0 text-[13px] text-danger">
            {invalid}
          </p>
        )}
        {localeIssues.length > 0 && <Issues messages={localeIssues} />}
      </div>
      <div className="flex flex-col gap-1.5 text-[13px] text-soft">
        <label htmlFor={selectId}>{t('config.defaultLocale')}</label>
        <select
          id={selectId}
          className="field w-[140px]"
          value={defaultLocale}
          aria-invalid={defaultIssues.length > 0 ? true : undefined}
          aria-describedby={defaultIssues.length > 0 ? `${selectId}-issue` : undefined}
          onChange={(e) => onChange(locales, e.target.value)}
        >
          {!locales.includes(defaultLocale) && <option value={defaultLocale}>{defaultLocale}</option>}
          {locales.map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
        </select>
        {defaultIssues.length > 0 && <Issues id={`${selectId}-issue`} messages={defaultIssues} />}
      </div>
    </section>
  )
}

function ProfileNameDialog(props: {
  title: string
  submitLabel: string
  initial?: string
  taken: string[]
  presets?: PresetInfo[]
  onClose: () => void
  onSubmit: (name: string, preset: string) => void
}) {
  const { title, submitLabel, initial = '', taken, presets, onClose, onSubmit } = props
  const [name, setName] = useState(initial)
  const [preset, setPreset] = useState(presets?.[0]?.id ?? '')
  const [invalid, setInvalid] = useState<string | null>(null)

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const value = name.trim()
    if (!SLOT_PATTERN.test(value)) return setInvalid(t('profile.nameInvalid'))
    if (taken.includes(value)) return setInvalid(t('profile.nameTaken', { name: value }))
    onSubmit(value, preset)
  }

  return (
    <Dialog title={title} onClose={onClose}>
      <form className="flex flex-col gap-4" noValidate onSubmit={submit}>
        <label className="flex flex-col gap-1.5 text-[13px] text-soft">
          {t('profile.name')}
          <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" spellCheck={false} className="field font-mono" />
        </label>
        {presets && (
          <label className="flex flex-col gap-1.5 text-[13px] text-soft">
            {t('profile.preset')}
            <select value={preset} onChange={(e) => setPreset(e.target.value)} className="field">
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title} ({p.id})
                </option>
              ))}
            </select>
          </label>
        )}
        {invalid && (
          <p role="alert" className="m-0 rounded-lg bg-danger-bg px-3 py-2 text-danger">
            {invalid}
          </p>
        )}
        <div className="flex justify-end gap-2.5">
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-primary">
            {submitLabel}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
