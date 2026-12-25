import { Alert, Button, Card, CardBody, Chip, Field, Heading, List, ListItem, NativeSelect, TextInput } from '@develma/ui'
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
import { useState, type FormEvent } from 'react'
import { useParams } from 'react-router'

import { ApiRequestError, request, requestList, requestWithEtag } from '../api.ts'
import { FieldError, IssueList, Issues, LoadError, Loading } from '../components/feedback.tsx'
import { FormDialog } from '../components/FormDialog.tsx'
import { LeaveGuard } from '../components/LeaveGuard.tsx'
import { Panel } from '../components/Panel.tsx'
import { Tag } from '../components/Tag.tsx'
import { applyProfileEdit, changeLines, isObject, profilesOf, removeProfile, renameProfile, setLocales } from '../config/edit.ts'
import { formatJson, JsonEditor, JsonPane, parseJson } from '../config/JsonEditor.tsx'
import { ProfileForm } from '../config/ProfileForm.tsx'
import { Versions } from '../config/Versions.tsx'
import { PageHeader } from '../layout/PageHeader.tsx'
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

/** 저장 뒤 알릴 산출물 수. 0인 수는 적지 않는다. */
function countsText(res: ConfigSaveResponse): string {
  return [
    ...(res.queued > 0 ? [t('config.savedQueued', { n: res.queued })] : []),
    ...(res.failed > 0 ? [t('config.savedFailed', { n: res.failed })] : []),
  ].join(' ')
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
  const presets = useQuery({ queryKey: queryKeys.presets, queryFn: () => requestList<PresetInfo>('/presets') })
  const templates = useQuery({
    queryKey: queryKeys.templates(p),
    queryFn: () => requestList<TemplateInfo>(`/projects/${seg(p)}/templates`),
  })

  const server = config.data
  const base = draft?.base ?? server
  // 초안의 문서는 null 일 수 있다(JSON 보기에서 `null` 을 친 때). `??` 로 고르면 서버 문서를 대신 저장한다.
  const doc = draft ? draft.doc : server?.data.config
  const changes = base && doc !== undefined ? changeLines(base.data.config, doc) : []
  const dirty = draft !== null && formatJson(draft.doc) !== formatJson(draft.base.data.config)
  // 고치기 전의 JSON 보기는 늘 서버 문서를 보인다 — 그사이 판이 바뀌어도 옛 글자가 새 판 위에 저장되지 않는다.
  const jsonShown = jsonText !== null && !draft && server ? formatJson(server.data.config) : jsonText
  const jsonError = jsonShown !== null && !parseJson(jsonShown).ok

  function edit(next: unknown) {
    if (!base) return
    setDraft({ doc: next, base })
    setNotice(null)
  }

  function onJsonChange(text: string) {
    setJsonText(text)
    const parsed = parseJson(text)
    if (parsed.ok) edit(parsed.value)
    // 아직 읽지 못하는 글자라도 치기 시작한 판을 바탕으로 잡아 둔다.
    else if (!draft) edit(doc)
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
      setNotice(t('config.saved', { v: res.version, counts: countsText(res) }).trim())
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
    return <LoadError message={error.message} busy={config.isFetching || presets.isFetching || templates.isFetching} onRetry={retry} />
  }
  if (!server || !base || doc === undefined || !presets.data || !templates.data) return <Loading />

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
      <PageHeader
        project={p}
        title={t('nav.config')}
        actions={
          <>
            {dirty && <Tag tone="wait">{t('config.dirty', { n: Math.max(changes.length, 1) })}</Tag>}
            {draft && (
              <Button color="neutral" onClick={settle}>
                {t('config.discard')}
              </Button>
            )}
            <Button color="neutral" disabled={jsonError} onClick={() => setJsonText(jsonShown === null ? formatJson(doc) : null)}>
              {jsonShown === null ? t('config.showJson') : t('config.showForm')}
            </Button>
            <Button disabled={!dirty || jsonError} loading={save.isPending} onClick={() => save.mutate({ body: doc, etag: base.etag })}>
              {t('config.save')}
            </Button>
          </>
        }
      >
        <p className="m-0 text-ui-muted">{t('config.current', { v: server.data.version })}</p>
      </PageHeader>

      <LeaveGuard dirty={dirty} body={t('config.leaveBody')} />

      {notice && (
        <Alert color="success" live="polite">
          {notice}
        </Alert>
      )}

      {conflict !== null && (
        <Alert
          color="warn"
          live="assertive"
          aria-label={t('config.conflictLabel')}
          action={
            <Button size="sm" color="neutral" loading={config.isFetching} onClick={() => void reload()}>
              {t('config.reload')}
            </Button>
          }
        >
          {t('config.conflict', { v: conflict })}
        </Alert>
      )}

      {error && (
        <Alert
          color="danger"
          live="assertive"
          aria-label={t('config.loadFailedLabel')}
          action={
            <Button size="sm" color="neutral" loading={config.isFetching} onClick={retry}>
              {t('config.retry')}
            </Button>
          }
        >
          {t('config.loadFailed', { message: errorText(error) })}
        </Alert>
      )}

      {comparing && draft && <Compare server={server} mine={draft.doc} onKeepMine={keepMine} onUseServer={settle} />}

      {saveError && (
        <Alert color="danger" live="assertive">
          {errorText(saveError)}
        </Alert>
      )}
      {listedIssues.length > 0 && (
        <Alert color="danger" live="assertive" title={t('config.issues')}>
          <IssueList issues={listedIssues} />
        </Alert>
      )}

      {jsonShown === null && (
        <LocalesCard
          locales={locales}
          defaultLocale={defaultLocale}
          localeIssues={issues.filter((i) => under(i.path, 'locales')).map((i) => i.message)}
          defaultIssues={issues.filter((i) => under(i.path, 'defaultLocale')).map((i) => i.message)}
          onChange={(next, def) => edit(setLocales(doc, next, def))}
        />
      )}

      <div className="flex flex-wrap items-start gap-5">
        {jsonShown === null ? (
          <>
            <Panel
              label={t('config.profiles')}
              title={t('config.profilesTitle')}
              actions={
                <Button size="sm" color="neutral" onClick={() => setDialog('add')}>
                  {t('config.addProfile')}
                </Button>
              }
              className="min-w-0 flex-[1_1_220px]"
            >
              <List flush emptyState={t('config.noProfiles')}>
                {names.map((name) => (
                  <ListItem
                    key={name}
                    isCurrent={name === current}
                    onClick={() => setSelected(name)}
                    title={
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate font-mono">{name}</span>
                        {profileIssues(name).length > 0 && <Tag tone="bad">{t('config.hasIssue')}</Tag>}
                      </span>
                    }
                  />
                ))}
              </List>
            </Panel>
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
              <Card className="flex-[4_1_560px]">
                <CardBody className="text-ui-muted">{t('config.pickProfile')}</CardBody>
              </Card>
            )}
          </>
        ) : (
          <JsonEditor text={jsonShown} onChange={onJsonChange} />
        )}

        <aside aria-label={changes.length > 0 ? t('config.changes') : t('config.history')} className="min-w-0 flex-[2_1_280px]">
          <Card>
            <CardBody className="flex flex-col gap-4">
              {changes.length > 0 && (
                <>
                  <Heading level={2} size="title">
                    {t('config.changes')}
                  </Heading>
                  <ul className="m-0 flex list-none flex-col gap-1.5 p-0 font-mono text-sub">
                    {changes.map((line) => (
                      <li
                        key={line}
                        className={`wrap-anywhere ${line.startsWith('+') ? 'text-ui-success-text' : line.startsWith('-') ? 'text-ui-danger-text' : 'text-ui-warn-text'}`}
                      >
                        {line}
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <Versions
                project={p}
                current={server.data.version}
                currentEtag={server.etag}
                blocked={draft !== null}
                onReverted={(res, from) => {
                  settle()
                  setNotice(t('config.reverted', { from, v: res.version, counts: countsText(res) }).trim())
                  invalidate()
                }}
              />
            </CardBody>
          </Card>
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
    <Panel title={t('config.compare')} bodyClassName="flex flex-col gap-4">
      <p className="m-0 text-ui-muted">{t('config.keepMineHint', { v })}</p>
      <div className="flex flex-wrap gap-4">
        <JsonPane label={t('config.serverDoc', { v })} doc={server.data.config} />
        <JsonPane label={t('config.myDoc')} doc={mine} />
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <Button color="neutral" onClick={onUseServer}>
          {t('config.useServer')}
        </Button>
        <Button onClick={onKeepMine}>{t('config.keepMine')}</Button>
      </div>
    </Panel>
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
    <Card role="region" aria-label={t('config.localesTitle')}>
      <CardBody className="flex flex-wrap items-start gap-6">
        <div className="flex min-w-0 flex-col gap-3">
          <Heading level={2} size="title">
            {t('config.localesTitle')}
          </Heading>
          <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
            {locales.map((l) => (
              <li key={l}>
                <Chip
                  shape="pill"
                  removeLabel={t('config.removeLocale', { locale: l })}
                  // 언어는 하나 이상이어야 한다.
                  isDisabled={locales.length === 1}
                  onRemove={() => remove(l)}
                >
                  {l}
                </Chip>
              </li>
            ))}
          </ul>
          <form noValidate onSubmit={add}>
            <Field label={t('config.newLocale')} isInvalid={invalid !== null} errorMessage={invalid && <FieldError>{invalid}</FieldError>}>
              <div className="flex flex-wrap items-center gap-2">
                <TextInput
                  value={adding}
                  onChange={(e) => setAdding(e.target.value)}
                  placeholder="ja"
                  spellCheck={false}
                  autoComplete="off"
                  className="w-32"
                />
                <Button type="submit" color="neutral">
                  {t('config.addLocale')}
                </Button>
              </div>
            </Field>
          </form>
          {localeIssues.length > 0 && <Issues messages={localeIssues} />}
        </div>
        <Field
          label={t('config.defaultLocale')}
          isInvalid={defaultIssues.length > 0}
          errorMessage={defaultIssues.length > 0 && <Issues messages={defaultIssues} />}
        >
          <NativeSelect value={defaultLocale} onChange={(e) => onChange(locales, e.target.value)} className="w-40">
            {!locales.includes(defaultLocale) && <option value={defaultLocale}>{defaultLocale}</option>}
            {locales.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </CardBody>
    </Card>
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

  function submit() {
    const value = name.trim()
    if (!SLOT_PATTERN.test(value)) return setInvalid(t('profile.nameInvalid'))
    if (taken.includes(value)) return setInvalid(t('profile.nameTaken', { name: value }))
    onSubmit(value, preset)
  }

  return (
    <FormDialog title={title} submitLabel={submitLabel} onSubmit={submit} onClose={onClose}>
      <Field label={t('profile.name')} isInvalid={invalid !== null} errorMessage={invalid && <FieldError>{invalid}</FieldError>}>
        <TextInput
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          className="w-full"
        />
      </Field>
      {presets && (
        <Field label={t('profile.preset')}>
          <NativeSelect value={preset} onChange={(e) => setPreset(e.target.value)} className="w-full">
            {presets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title} ({p.id})
              </option>
            ))}
          </NativeSelect>
        </Field>
      )}
    </FormDialog>
  )
}
