import {
  Alert,
  Button,
  Card,
  CardBody,
  Cell,
  Chip,
  Column,
  ConfirmDialog,
  EmptyState,
  Field,
  Heading,
  IconButton,
  List,
  ListItem,
  NativeSelect,
  Row as TableRow,
  SystemIcon,
  Table,
  TableBody,
  TableHeader,
  TextInput,
} from '@develma/ui'
import {
  CUSTOM_PRESET_PREFIX,
  SLOT_PATTERN,
  type ConfigIssue,
  type CustomPresetResponse,
  type PresetDef,
  type PresetInfo,
  type PresetSaveResponse,
  type PresetUser,
} from '@mintage/core/light'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { ApiRequestError, apiUrl, request, requestWithEtag } from '../api.ts'
import { FieldError, IssueList, Issues, LoadError, Loading } from '../components/feedback.tsx'
import { IssueField } from '../components/IssueField.tsx'
import { Tag } from '../components/Tag.tsx'
import { JsonPane } from '../config/JsonEditor.tsx'
import { PageHeader, pageTitle } from '../layout/PageHeader.tsx'
import { queryKeys, seg } from '../queries.ts'
import { t, type StringKey } from '../strings.ts'
import { useIsNarrow } from '../useIsNarrow.ts'

type Filter = 'all' | 'builtin' | 'custom'

/** 편집 칸에 무엇을 여는가: 새로 만들기, 내 프리셋 고치기, 내장 템플릿 프리셋 복제. */
type Panel = { mode: 'new' } | { mode: 'edit'; name: string } | { mode: 'clone'; from: PresetInfo }

type Loaded = { data: CustomPresetResponse; etag: string }

const isCustom = (p: PresetInfo) => !p.builtin
// 묶음(favicon·resize) 프리셋은 전용 생성기를 써서 템플릿 프리셋으로 옮길 수 없다.
const canClone = (p: PresetInfo) => p.builtin && p.kind === 'template'
const customName = (id: string) => id.slice(CUSTOM_PRESET_PREFIX.length)
const userText = (users: PresetUser[]) => users.map((u) => `${u.project} · ${u.profile}`).join(', ')

function errorText(err: unknown): string {
  return err instanceof ApiRequestError ? err.message : t('error.network')
}

function sizeLines(p: PresetInfo): string[] {
  if (p.devices) return Object.entries(p.devices).map(([key, d]) => `${key} ${d.width}×${d.height}`)
  if (p.outputs.length === 0) return [t('presets.sizeByProfile')]
  return [...new Set(p.outputs.map((o) => `${o.width}×${o.height}`))]
}

function constraintText(p: PresetInfo): string {
  const parts = [...new Set(p.outputs.map((o) => o.format.toUpperCase()))]
  const formats = parts.length > 0 ? [parts.join('·')] : []
  const alpha = p.outputs.some((o) => !o.alpha) ? [t('presets.noAlpha')] : []
  const c = p.constraints
  const count =
    c?.minCount !== undefined && c.maxCount !== undefined
      ? [t('presets.countRange', { min: c.minCount, max: c.maxCount })]
      : c?.minCount !== undefined
        ? [t('presets.countMin', { min: c.minCount })]
        : c?.maxCount !== undefined
          ? [t('presets.countMax', { max: c.maxCount })]
          : []
  const bundle = p.kind === 'template' ? [] : [t('presets.bundle')]
  const all = [...formats, ...alpha, ...count, ...bundle]
  return all.length > 0 ? all.join(', ') : '-'
}

/** 프리셋: 내장·사용자 프리셋 표, 거르기, 사용자 프리셋 만들기·고치기·지우기, 내장 템플릿 프리셋 복제, 규격표 내보내기. */
export function Presets() {
  const presets = useQuery({ queryKey: queryKeys.presets, queryFn: () => request<PresetInfo[]>('GET', '/presets') })
  const [filter, setFilter] = useState<Filter>('all')
  const [panel, setPanel] = useState<Panel | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const list = presets.data ?? []
  const shown = list.filter((p) => filter === 'all' || (filter === 'custom') === isCustom(p))

  function open(next: Panel) {
    setPanel(next)
    setNotice(null)
  }

  const filters: { key: Filter; label: StringKey; n: number }[] = [
    { key: 'all', label: 'presets.filterAll', n: list.length },
    { key: 'builtin', label: 'presets.filterBuiltin', n: list.filter((p) => !isCustom(p)).length },
    { key: 'custom', label: 'presets.filterCustom', n: list.filter(isCustom).length },
  ]

  return (
    <>
      <PageHeader
        title={t('nav.presets')}
        actions={
          <>
            <Button color="neutral" href={apiUrl('/presets?format=table')} download="mintage-presets.txt">
              {t('presets.export')}
            </Button>
            <Button onClick={() => open({ mode: 'new' })}>{t('presets.new')}</Button>
          </>
        }
      >
        <p className="m-0 text-ui-muted">{t('presets.intro')}</p>
      </PageHeader>

      <div role="group" aria-label={t('presets.filter')} className="flex flex-wrap gap-2">
        {filters.map((f) => (
          <Chip key={f.key} shape="pill" variant="outline" isSelected={filter === f.key} onPress={() => setFilter(f.key)}>
            {t(f.label, { n: f.n })}
          </Chip>
        ))}
      </div>

      {presets.isPending && <Loading />}
      {presets.isError && <LoadError message={errorText(presets.error)} busy={presets.isFetching} onRetry={() => void presets.refetch()} />}

      {presets.data && (
        <div className="flex flex-wrap items-start gap-4">
          <PresetTable
            presets={shown}
            onEdit={(p) => open({ mode: 'edit', name: customName(p.id) })}
            onClone={(p) => open({ mode: 'clone', from: p })}
          />
          <Card role="region" aria-label={t('presets.panel')} className="min-w-0 flex-[1_1_340px] max-sm:basis-full">
            <CardBody className="flex flex-col gap-4">
              {notice && (
                <Alert color="success" live="polite">
                  {notice}
                </Alert>
              )}
              {panel === null ? (
                <p className="m-0 text-ui-muted">{t('presets.pick')}</p>
              ) : panel.mode === 'edit' ? (
                <EditCustom
                  key={panel.name}
                  name={panel.name}
                  info={list.find((p) => p.id === CUSTOM_PRESET_PREFIX + panel.name)}
                  onClose={() => setPanel(null)}
                  onSaved={setNotice}
                />
              ) : (
                <PresetForm
                  key={panel.mode === 'clone' ? panel.from.id : 'new'}
                  initial={panel.mode === 'clone' ? defOf(panel.from) : null}
                  heading={panel.mode === 'clone' ? t('presets.cloneTitle', { id: panel.from.id }) : t('presets.newTitle')}
                  suggestedName={panel.mode === 'clone' ? `${panel.from.id.split('/').pop()}-copy` : ''}
                  existing={list}
                  onClose={() => setPanel(null)}
                  onSaved={(name, message) => {
                    open({ mode: 'edit', name })
                    setNotice(message)
                  }}
                />
              )}
              <p className="m-0 text-sub text-ui-muted">{t('presets.note')}</p>
            </CardBody>
          </Card>
        </div>
      )}
    </>
  )
}

function PresetTable({
  presets,
  onEdit,
  onClone,
}: {
  presets: PresetInfo[]
  onEdit: (p: PresetInfo) => void
  onClone: (p: PresetInfo) => void
}) {
  const isNarrow = useIsNarrow()
  if (presets.length === 0) return <EmptyState title={t('presets.empty')} className="flex-[3_1_600px]" />

  const kind = (p: PresetInfo) => (
    <Tag tone={isCustom(p) ? 'ok' : 'none'}>
      {t(isCustom(p) ? 'presets.kindCustom' : p.kind === 'template' ? 'presets.kindBuiltin' : 'presets.kindBundle')}
    </Tag>
  )
  const action = (p: PresetInfo) =>
    isCustom(p) ? (
      <Button size="sm" color="neutral" onClick={() => onEdit(p)}>
        {t('presets.edit')}
      </Button>
    ) : canClone(p) ? (
      <Button size="sm" color="neutral" onClick={() => onClone(p)}>
        {t('presets.clone')}
      </Button>
    ) : (
      <span className="text-sub text-ui-muted">{t('presets.noClone')}</span>
    )

  // TODO(develma-ui): 좁은 화면에서 줄마다 접히는 Table 이 생기면 지운다(토큰 화면과 같다).
  if (isNarrow) {
    return (
      <Card className="min-w-0 basis-full">
        <CardBody>
          <List aria-label={t('presets.table')} wrap divider flush>
            {presets.map((p) => (
              <ListItem
                key={p.id}
                title={
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-mono">{p.id}</span> {kind(p)}
                  </span>
                }
                action={action(p)}
              >
                <span className="block">{p.title}</span>
                <span className="block">{sizeLines(p).join(' · ')}</span>
                <span className="block">{constraintText(p)}</span>
                <span className="block">
                  {t('presets.colUsedBy')}: {p.usedBy.length}
                </span>
              </ListItem>
            ))}
          </List>
        </CardBody>
      </Card>
    )
  }
  return (
    <Table aria-label={t('presets.table')} verticalAlign="top" className="min-w-0 flex-[3_1_600px]">
      <TableHeader>
        <Column isRowHeader>{t('presets.colName')}</Column>
        <Column>{t('presets.colOutputs')}</Column>
        <Column>{t('presets.colConstraints')}</Column>
        <Column>{t('presets.colUsedBy')}</Column>
        <Column align="end">
          <span className="sr-only">{t('presets.colActions')}</span>
        </Column>
      </TableHeader>
      <TableBody>
        {presets.map((p) => (
          <TableRow key={p.id} id={p.id}>
            <Cell>
              <div className="font-mono">{p.id}</div>
              <div className="mb-1 text-sub text-ui-muted">{p.title}</div>
              {kind(p)}
            </Cell>
            <Cell nowrap>
              {sizeLines(p).map((line) => (
                <div key={line}>{line}</div>
              ))}
            </Cell>
            <Cell>{constraintText(p)}</Cell>
            <Cell>{p.usedBy.length}</Cell>
            <Cell align="end" nowrap>
              {action(p)}
            </Cell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

/** 내 프리셋 하나를 판(ETag)과 함께 불러와 폼에 넘긴다. */
function EditCustom({
  name,
  info,
  onClose,
  onSaved,
}: {
  name: string
  info: PresetInfo | undefined
  onClose: () => void
  onSaved: (message: string) => void
}) {
  const custom = useQuery({
    queryKey: queryKeys.customPreset(name),
    queryFn: async (): Promise<Loaded> => {
      const { data, etag } = await requestWithEtag<CustomPresetResponse>(`/presets/custom/${seg(name)}`)
      return { data, etag: etag ?? `"v${data.version}"` }
    },
  })
  // 오류 화면은 처음 불러오기에만 쓴다. 한 번 불러온 뒤의 실패(다시 불러오기)는 폼이 알리고 초안을 그대로 둔다.
  if (!custom.data) {
    return custom.isError ? (
      <LoadError message={errorText(custom.error)} busy={custom.isFetching} onRetry={() => void custom.refetch()} />
    ) : (
      <Loading />
    )
  }
  return (
    <PresetForm
      initial={custom.data.data.preset}
      heading={CUSTOM_PRESET_PREFIX + name}
      name={name}
      loaded={custom.data}
      usedBy={info?.usedBy ?? []}
      reload={async () => {
        // 실패하면 옛 판을 「다시 불러온 판」으로 보이면 안 되므로 던진다.
        const result = await custom.refetch()
        if (result.isError) throw result.error
        return result.data!
      }}
      onClose={onClose}
      onSaved={(_, message) => onSaved(message)}
    />
  )
}

// ---- 폼 상태 ----

type Row = Record<string, string>
type Frame = NonNullable<PresetDef['devices']>[string]['frame']

type Form = {
  name: string
  title: string
  localized: boolean
  defaultTemplate: string
  outputs: Row[]
  devices: Row[]
  minCount: string
  maxCount: string
  localeMap: Row[]
  sources: Row[]
  /** 기기 틀은 폼에서 고치지 않는다. 고칠 때 있던 값을 기기 ID 로 다시 붙인다. */
  frames: Record<string, Frame>
}

const blankOutput = (): Row => ({ name: 'image', width: '', height: '', format: 'png', alpha: 'yes' })
const str = (n: number | undefined) => (n === undefined ? '' : String(n))

function defOf(p: PresetInfo): PresetDef {
  const { id: _id, kind: _kind, version: _version, target: _target, builtin: _builtin, usedBy: _usedBy, ...def } = p
  return def
}

function formOf(def: PresetDef | null, name: string): Form {
  return {
    name,
    title: def?.title ?? '',
    localized: def?.localized ?? true,
    defaultTemplate: def?.defaultTemplate ?? '',
    outputs:
      def && def.outputs.length > 0
        ? def.outputs.map((o) => ({
            name: o.name,
            width: str(o.width),
            height: str(o.height),
            format: o.format,
            alpha: o.alpha ? 'yes' : 'no',
          }))
        : [blankOutput()],
    devices: Object.entries(def?.devices ?? {}).map(([key, d]) => ({ key, title: d.title, width: str(d.width), height: str(d.height) })),
    minCount: str(def?.constraints?.minCount),
    maxCount: str(def?.constraints?.maxCount),
    localeMap: Object.entries(def?.localeMap ?? {}).map(([locale, folder]) => ({ locale, folder })),
    sources: (def?.sources ?? []).map((s) => ({ url: s.url, checkedAt: s.checkedAt })),
    frames: Object.fromEntries(Object.entries(def?.devices ?? {}).map(([key, d]) => [key, d.frame])),
  }
}

// 빈 칸은 null 로 보낸다 — 검증은 서버가 하고 그 이슈가 칸 옆에 붙는다.
const num = (s: string) => (s.trim() === '' ? null : Number(s))
const filled = (r: Row) => Object.values(r).some((v) => v.trim() !== '')

/**
 * 본문에서 객체 키가 되는 칸(기기 ID·언어)의 빈 값과 중복을 줄 번호별로 찾는다.
 * Object.fromEntries 는 같은 키의 앞 줄을 말없이 버리므로 보내기 전에 막아야 한다.
 */
function keyProblems(rows: Row[], key: string, missing: StringKey, duplicate: StringKey): Map<number, string> {
  const problems = new Map<number, string>()
  const seen = new Map<string, number[]>()
  rows.forEach((row, i) => {
    if (!filled(row)) return
    const value = (row[key] ?? '').trim()
    if (value === '') problems.set(i, t(missing))
    else seen.set(value, [...(seen.get(value) ?? []), i])
  })
  for (const [value, at] of seen) if (at.length > 1) for (const i of at) problems.set(i, t(duplicate, { key: value }))
  return problems
}

/** 폼을 PUT 본문으로. 비운 줄(기기·언어·출처)은 뺀다. */
function bodyOf(f: Form): Record<string, unknown> {
  const body: Record<string, unknown> = {
    title: f.title,
    localized: f.localized,
    outputs: f.outputs.map((o) => ({
      name: o.name,
      width: num(o.width),
      height: num(o.height),
      format: o.format,
      alpha: o.alpha === 'yes',
    })),
  }
  const devices = f.devices.filter(filled)
  if (devices.length > 0) {
    body.devices = Object.fromEntries(
      devices.map((d) => {
        const frame = f.frames[d.key!]
        return [d.key, { title: d.title, width: num(d.width!), height: num(d.height!), ...(frame ? { frame } : {}) }]
      }),
    )
  }
  if (f.defaultTemplate.trim() !== '') body.defaultTemplate = f.defaultTemplate.trim()
  if (f.minCount.trim() !== '' || f.maxCount.trim() !== '') {
    body.constraints = {
      ...(f.minCount.trim() !== '' ? { minCount: num(f.minCount) } : {}),
      ...(f.maxCount.trim() !== '' ? { maxCount: num(f.maxCount) } : {}),
    }
  }
  const locales = f.localeMap.filter(filled)
  if (locales.length > 0) body.localeMap = Object.fromEntries(locales.map((l) => [l.locale, l.folder]))
  body.sources = f.sources.filter(filled).map((s) => ({ url: s.url, checkedAt: s.checkedAt }))
  return body
}

type Broken = { project: string; issues: ConfigIssue[] }[]

function PresetForm(props: {
  initial: PresetDef | null
  heading: string
  /** 있으면 고치기(If-Match), 없으면 만들기(If-None-Match: *). */
  name?: string
  loaded?: Loaded
  usedBy?: PresetUser[]
  suggestedName?: string
  existing?: PresetInfo[]
  reload?: () => Promise<Loaded>
  onClose: () => void
  onSaved: (name: string, message: string) => void
}) {
  const { initial, heading, loaded, usedBy = [], reload, onClose, onSaved } = props
  const editing = props.name !== undefined
  const queryClient = useQueryClient()
  const [form, setForm] = useState<Form>(() => formOf(initial, props.name ?? props.suggestedName ?? ''))
  const [base, setBase] = useState<Loaded | undefined>(loaded)
  const [nameError, setNameError] = useState<string | null>(null)
  const [issues, setIssues] = useState<ConfigIssue[]>([])
  const [broken, setBroken] = useState<Broken>([])
  const [conflict, setConflict] = useState<number | null>(null)
  const [server, setServer] = useState<Loaded | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [reloadError, setReloadError] = useState<string | null>(null)
  // 기기 ID·언어 줄의 문제는 저장을 한 번 눌러 본 뒤부터 보인다(치는 도중에 빈 칸을 탓하지 않게).
  const [checked, setChecked] = useState(false)
  const deviceProblems = keyProblems(form.devices, 'key', 'presets.deviceKeyMissing', 'presets.deviceKeyDuplicate')
  const localeProblems = keyProblems(form.localeMap, 'locale', 'presets.localeMissing', 'presets.localeDuplicate')
  const rowsBlocked = checked && (deviceProblems.size > 0 || localeProblems.size > 0)

  const set = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }))

  function resetErrors() {
    setIssues([])
    setBroken([])
    setConflict(null)
    setServer(null)
    setDeleteError(null)
    setReloadError(null)
  }

  const save = useMutation({
    mutationFn: ({ name, body }: { name: string; body: unknown }) =>
      request<PresetSaveResponse>('PUT', `/presets/custom/${seg(name)}`, {
        body,
        headers: base ? { 'If-Match': base.etag } : { 'If-None-Match': '*' },
      }),
    onSuccess: (res, { name, body }) => {
      setBase({ data: { version: res.version, preset: body as PresetDef }, etag: `"v${res.version}"` })
      const queued = res.projects.reduce((sum, p) => sum + p.queued, 0)
      void queryClient.invalidateQueries({ queryKey: queryKeys.presets })
      // 이 프리셋을 쓰는 프로젝트의 산출물 수가 바뀐다.
      if (res.projects.length > 0) void queryClient.invalidateQueries({ queryKey: queryKeys.projects })
      onSaved(name, t('presets.saved', { name, v: res.version, queued }))
    },
    onError: (err) => {
      if (!(err instanceof ApiRequestError)) return
      if (err.status === 412) setConflict(typeof err.body.version === 'number' ? err.body.version : 0)
      if (err.status === 422 && Array.isArray(err.body.projects)) setBroken(err.body.projects as Broken)
      else if (err.status === 422) setIssues(err.body.error.issues ?? [])
    },
  })

  function submit() {
    const name = props.name ?? form.name.trim()
    if (!editing) {
      if (!SLOT_PATTERN.test(name)) return setNameError(t('presets.nameInvalid'))
      if (props.existing?.some((p) => p.id === CUSTOM_PRESET_PREFIX + name)) return setNameError(t('presets.nameTaken', { name }))
    }
    setNameError(null)
    resetErrors()
    setChecked(true)
    if (deviceProblems.size > 0 || localeProblems.size > 0) return
    save.mutate({ name, body: bodyOf(form) })
  }

  async function reloadServer() {
    if (!reload) return
    setReloadError(null)
    try {
      setServer(await reload())
    } catch (err) {
      setReloadError(errorText(err))
    }
  }

  function takeServer() {
    if (!server) return
    setForm(formOf(server.data.preset, form.name))
    setBase(server)
    resetErrors()
  }

  function keepMine() {
    if (!server) return
    setBase(server)
    setConflict(null)
    setServer(null)
  }

  const at = (prefix: string) =>
    issues
      .filter((i) => i.path === prefix || i.path.startsWith(`${prefix}.`))
      .map((i) => (i.path === prefix ? i.message : `${i.path}: ${i.message}`))
  const placedPrefixes = ['title', 'localized', 'defaultTemplate', 'outputs', 'devices', 'constraints', 'localeMap', 'sources']
  const unplaced = issues.filter((i) => !placedPrefixes.some((p) => i.path === p || i.path.startsWith(`${p}.`)))
  const inUse = usedBy.length > 0
  const saveError =
    save.error && !(save.error instanceof ApiRequestError && (save.error.status === 412 || save.error.status === 422)) ? save.error : null
  const createConflict = conflict !== null && !editing

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Heading level={2} size="title" className="font-mono wrap-anywhere">
          {heading}
        </Heading>
        <div className="flex items-center gap-2">
          {base && <Tag tone="ok">{t('presets.version', { v: base.data.version })}</Tag>}
          <Button size="sm" color="neutral" onClick={onClose}>
            {t('presets.close')}
          </Button>
        </div>
      </div>

      {!editing && (
        <Field
          label={t('presets.name')}
          description={t('presets.nameHint')}
          isInvalid={nameError !== null}
          errorMessage={nameError && <FieldError>{nameError}</FieldError>}
        >
          <TextInput
            prefix={<span className="font-mono text-ui-muted">{CUSTOM_PRESET_PREFIX}</span>}
            className="w-full"
            value={form.name}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => set({ name: e.target.value })}
          />
        </Field>
      )}

      <IssueField label={t('presets.title')} issues={at('title')}>
        <TextInput className="w-full" value={form.title} onChange={(e) => set({ title: e.target.value })} />
      </IssueField>
      <div className="flex flex-wrap gap-4">
        <IssueField label={t('presets.localized')} issues={at('localized')}>
          <NativeSelect value={form.localized ? 'yes' : 'no'} onChange={(e) => set({ localized: e.target.value === 'yes' })}>
            <option value="yes">{t('presets.yes')}</option>
            <option value="no">{t('presets.no')}</option>
          </NativeSelect>
        </IssueField>
        <IssueField
          label={t('presets.defaultTemplate')}
          hint={t('presets.defaultTemplateHint')}
          issues={at('defaultTemplate')}
          className="flex-[1_1_200px]"
        >
          <TextInput
            className="w-full"
            value={form.defaultTemplate}
            placeholder="builtin/og-basic"
            onChange={(e) => set({ defaultTemplate: e.target.value })}
          />
        </IssueField>
      </div>

      <Rows
        legend={t('presets.outputs')}
        rows={form.outputs}
        columns={[
          { key: 'name', label: t('presets.outputName') },
          { key: 'width', label: t('presets.width'), number: true },
          { key: 'height', label: t('presets.height'), number: true },
          {
            key: 'format',
            label: t('presets.format'),
            options: [
              { value: 'png', label: 'PNG' },
              { value: 'jpeg', label: 'JPEG' },
            ],
          },
          {
            key: 'alpha',
            label: t('presets.alpha'),
            options: [
              { value: 'yes', label: t('presets.alphaYes') },
              { value: 'no', label: t('presets.alphaNo') },
            ],
          },
        ]}
        addLabel={t('presets.addOutput')}
        blank={blankOutput}
        minRows={1}
        rowIssues={(_, i) => at(`outputs.${i}`)}
        issues={issues.filter((i) => i.path === 'outputs').map((i) => i.message)}
        onChange={(outputs) => set({ outputs })}
      />
      <Rows
        legend={t('presets.devices')}
        rows={form.devices}
        columns={[
          { key: 'key', label: t('presets.deviceKey') },
          { key: 'title', label: t('presets.deviceTitle') },
          { key: 'width', label: t('presets.deviceWidth'), number: true },
          { key: 'height', label: t('presets.deviceHeight'), number: true },
        ]}
        addLabel={t('presets.addDevice')}
        blank={() => ({ key: '', title: '', width: '', height: '' })}
        rowIssues={(row, i) => [
          ...(checked && deviceProblems.has(i) ? [deviceProblems.get(i)!] : []),
          ...(row.key ? at(`devices.${row.key}`) : []),
        ]}
        issues={issues.filter((i) => i.path === 'devices').map((i) => i.message)}
        onChange={(devices) => set({ devices })}
      />
      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className="mb-1.5 p-0 font-medium">{t('presets.shots')}</legend>
        <div className="flex flex-wrap gap-4">
          <IssueField label={t('presets.minCount')} issues={at('constraints.minCount')}>
            <TextInput type="number" min={0} className="w-28" value={form.minCount} onChange={(e) => set({ minCount: e.target.value })} />
          </IssueField>
          <IssueField label={t('presets.maxCount')} issues={at('constraints.maxCount')}>
            <TextInput type="number" min={1} className="w-28" value={form.maxCount} onChange={(e) => set({ maxCount: e.target.value })} />
          </IssueField>
        </div>
        <Issues messages={issues.filter((i) => i.path === 'constraints').map((i) => i.message)} />
      </fieldset>
      <Rows
        legend={t('presets.localeMap')}
        rows={form.localeMap}
        columns={[
          { key: 'locale', label: t('presets.locale') },
          { key: 'folder', label: t('presets.folder') },
        ]}
        addLabel={t('presets.addLocale')}
        blank={() => ({ locale: '', folder: '' })}
        rowIssues={(row, i) => [
          ...(checked && localeProblems.has(i) ? [localeProblems.get(i)!] : []),
          ...(row.locale ? at(`localeMap.${row.locale}`) : []),
        ]}
        issues={issues.filter((i) => i.path === 'localeMap').map((i) => i.message)}
        onChange={(localeMap) => set({ localeMap })}
      />
      <Rows
        legend={t('presets.sources')}
        rows={form.sources}
        columns={[
          { key: 'url', label: t('presets.sourceUrl') },
          { key: 'checkedAt', label: t('presets.checkedAt') },
        ]}
        addLabel={t('presets.addSource')}
        blank={() => ({ url: '', checkedAt: '' })}
        rowIssues={(_, i) => at(`sources.${i}`)}
        issues={issues.filter((i) => i.path === 'sources').map((i) => i.message)}
        onChange={(sources) => set({ sources })}
      />

      {editing && (
        <Alert color="info">
          {inUse ? t('presets.regenerate', { n: usedBy.length, list: userText(usedBy) }) : t('presets.regenerateNone')}
        </Alert>
      )}

      {conflict !== null && (
        <Alert
          color="warn"
          live="assertive"
          aria-label={t('presets.conflictLabel')}
          action={
            !createConflict && (
              <Button size="sm" color="neutral" onClick={() => void reloadServer()}>
                {t('presets.reload')}
              </Button>
            )
          }
        >
          {createConflict ? t('presets.nameTaken', { name: form.name.trim() }) : t('presets.conflict', { v: conflict })}
        </Alert>
      )}
      {server && (
        <section aria-label={t('presets.compare')} className="flex flex-col gap-3">
          <p className="m-0 text-ui-muted">{t('presets.keepMineHint', { v: server.data.version })}</p>
          <div className="flex flex-wrap gap-4">
            <JsonPane label={t('presets.serverDoc', { v: server.data.version })} doc={server.data.preset} />
            <JsonPane label={t('presets.myDoc')} doc={bodyOf(form)} />
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button color="neutral" onClick={takeServer}>
              {t('presets.useServer')}
            </Button>
            {/* 이 카드의 주요 단추는 아래의 「저장」 하나다. */}
            <Button color="neutral" onClick={keepMine}>
              {t('presets.keepMine')}
            </Button>
          </div>
        </section>
      )}

      {broken.length > 0 && (
        <Alert color="danger" live="assertive" title={t('presets.breaks')}>
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {broken.map((b) => (
              <li key={b.project} className="flex flex-col gap-0.5">
                <span className="font-mono font-medium">{b.project}</span>
                <IssueList issues={b.issues} />
              </li>
            ))}
          </ul>
        </Alert>
      )}
      {unplaced.length > 0 && (
        <Alert color="danger" live="assertive" title={t('presets.issues')}>
          <IssueList issues={unplaced} />
        </Alert>
      )}
      {rowsBlocked && (
        <Alert color="danger" live="assertive">
          {t('presets.rowsInvalid')}
        </Alert>
      )}
      {(saveError || deleteError || reloadError) && (
        <Alert color="danger" live="assertive">
          {reloadError ?? deleteError ?? errorText(saveError)}
        </Alert>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2">
        {editing && (
          <>
            {inUse && <span className="mr-auto text-sub text-ui-muted">{t('presets.deleteReason')}</span>}
            <Button color="danger" disabled={inUse || !base} onClick={() => setDeleting(true)}>
              {inUse ? t('presets.deleteInUse') : t('presets.delete')}
            </Button>
          </>
        )}
        <Button loading={save.isPending} onClick={submit}>
          {t('presets.save')}
        </Button>
      </div>

      {deleting && base && props.name !== undefined && (
        <DeletePreset
          name={props.name}
          etag={base.etag}
          onClose={() => setDeleting(false)}
          onDeleted={onClose}
          onFailed={(err) => {
            setDeleting(false)
            if (err instanceof ApiRequestError && err.status === 409 && Array.isArray(err.body.usedBy)) {
              setDeleteError(t('presets.inUse', { list: userText(err.body.usedBy as PresetUser[]) }))
              void queryClient.invalidateQueries({ queryKey: queryKeys.presets })
            } else if (err instanceof ApiRequestError && err.status === 412) {
              setConflict(typeof err.body.version === 'number' ? err.body.version : 0)
            } else {
              setDeleteError(errorText(err))
            }
          }}
        />
      )}
    </>
  )
}

function DeletePreset({
  name,
  etag,
  onClose,
  onDeleted,
  onFailed,
}: {
  name: string
  etag: string
  onClose: () => void
  onDeleted: () => void
  onFailed: (err: unknown) => void
}) {
  const queryClient = useQueryClient()
  const id = CUSTOM_PRESET_PREFIX + name

  async function remove() {
    try {
      await request('DELETE', `/presets/custom/${seg(name)}`, { headers: { 'If-Match': etag } })
      await queryClient.invalidateQueries({ queryKey: queryKeys.presets })
      onDeleted()
    } catch (err) {
      onFailed(err)
    }
  }

  return (
    <ConfirmDialog
      isOpen
      tone="danger"
      fallbackFocusRef={pageTitle}
      title={t('presets.deleteTitle', { id })}
      description={t('presets.deleteBody', { id })}
      confirmLabel={t('presets.deleteConfirm')}
      onConfirm={remove}
      onOpenChange={onClose}
    />
  )
}

type RowColumn = { key: string; label: string; number?: boolean; options?: { value: string; label: string }[] }

/** 같은 모양의 줄 목록(출력·기기·언어 폴더·출처). 입력의 이름은 「칸 이름 + 줄 번호」다. */
function Rows(props: {
  legend: string
  rows: Row[]
  columns: RowColumn[]
  addLabel: string
  blank: () => Row
  minRows?: number
  rowIssues: (row: Row, index: number) => string[]
  issues: string[]
  onChange: (rows: Row[]) => void
}) {
  const { legend, rows, columns, addLabel, blank, minRows = 0, rowIssues, issues, onChange } = props
  const update = (i: number, key: string, value: string) => onChange(rows.map((r, n) => (n === i ? { ...r, [key]: value } : r)))
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
      <legend className="mb-1.5 p-0 font-medium">{legend}</legend>
      {rows.map((row, i) => {
        const messages = rowIssues(row, i)
        return (
          <div key={i} className="flex flex-col gap-1">
            <div className="flex items-start gap-1">
              <div className="flex min-w-0 flex-1 flex-wrap gap-2">
                {columns.map((c) => {
                  const label = `${c.label} ${i + 1}`
                  return c.options ? (
                    <NativeSelect
                      key={c.key}
                      aria-label={label}
                      className="min-w-0 flex-[1_1_90px]"
                      value={row[c.key] ?? ''}
                      onChange={(e) => update(i, c.key, e.target.value)}
                    >
                      {c.options.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </NativeSelect>
                  ) : (
                    <TextInput
                      key={c.key}
                      aria-label={label}
                      placeholder={c.label}
                      type={c.number ? 'number' : 'text'}
                      min={c.number ? 1 : undefined}
                      className={`min-w-0 ${c.number ? 'flex-[1_1_100px]' : 'flex-[2_1_140px]'}`}
                      value={row[c.key] ?? ''}
                      onChange={(e) => update(i, c.key, e.target.value)}
                    />
                  )
                })}
              </div>
              {rows.length > minRows && (
                <IconButton
                  label={t('presets.removeRow', { section: legend, n: i + 1 })}
                  icon={<SystemIcon name="close" />}
                  onClick={() => onChange(rows.filter((_, n) => n !== i))}
                />
              )}
            </div>
            {messages.length > 0 && <Issues messages={messages} />}
          </div>
        )
      })}
      {issues.length > 0 && <Issues messages={issues} />}
      <Button size="sm" color="neutral" className="self-start" onClick={() => onChange([...rows, blank()])}>
        {addLabel}
      </Button>
    </fieldset>
  )
}
