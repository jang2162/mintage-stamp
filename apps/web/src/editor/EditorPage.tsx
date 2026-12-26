import {
  Alert,
  Button,
  ConfirmDialog,
  Field,
  IconButton,
  NativeSelect,
  Segment,
  SegmentedControl,
  SystemIcon,
  TextInput,
  Toolbar,
  ToolbarGroup,
} from '@develma/ui'
import {
  missingInputs,
  SLOT_PATTERN,
  type AssetInfo,
  type ConfigResponse,
  type MissingCombo,
  type FontInfo,
  type PresetInfo,
  type PresetRegistry,
  type ProjectConfig,
  type SourceInfo,
  type TemplateDoc,
  type TemplateInfo,
} from '@mintage/core/light'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useMemo, useState, useSyncExternalStore } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router'

import { ApiRequestError, request, requestList, requestWithEtag } from '../api.ts'
import { FieldError, LoadError, Loading } from '../components/feedback.tsx'
import { FormDialog } from '../components/FormDialog.tsx'
import { LeaveGuard } from '../components/LeaveGuard.tsx'
import { copyName } from '../format.ts'
import { Panel } from '../components/Panel.tsx'
import { Tag } from '../components/Tag.tsx'
import { JsonPane } from '../config/JsonEditor.tsx'
import { editorPath, queryKeys, seg, templatePath, usageText } from '../queries.ts'
import { presetRegistry } from '../registry.ts'
import { t, type StringKey } from '../strings.ts'
import { Canvas, comboOutput } from './Canvas.tsx'
import { comboDevices, comboLocales, comboSources, comboUsers, comboVars, fitCombo } from './combo.ts'
import { addLayer, assetLayer, type Size } from './layers.ts'
import { LayersPanel } from './LayersPanel.tsx'
import { MissingPanel } from './MissingPanel.tsx'
import { createPendingEdits, PendingEditsContext } from './pending.ts'
import { PreviewPane } from './PreviewPane.tsx'
import { PropsPanel, type FocusTarget } from './PropsPanel.tsx'
import { setTemplateAt, useEditor, type Combo, type EditorInit, type SaveResult } from './state.ts'

type Kind = 'template' | 'config'

/**
 * 내장 템플릿을 복제한 편집기가 새 경로로 넘겨주는 설정 초안(location.state.draft).
 * 장의 template 을 복제본으로 바꾼 것이고 저장 전이라 새 편집기는 dirty 로 연다.
 */
type HandOver = { config: ProjectConfig; savedConfig: ProjectConfig; configVersion: number }

const versionOf = (etag: string | null): number | null => {
  const m = etag?.match(/^"v(\d+)"$/)
  return m ? Number(m[1]) : null
}

async function loadTemplate(project: string, id: string, builtin: boolean): Promise<{ doc: TemplateDoc; version: number | null }> {
  if (builtin) return { doc: await request<TemplateDoc>('GET', templatePath(project, id)), version: null }
  const { data, etag } = await requestWithEtag<TemplateDoc>(templatePath(project, id))
  return { doc: data, version: versionOf(etag) }
}

async function loadConfig(project: string): Promise<{ data: ConfigResponse; etag: string }> {
  const { data, etag } = await requestWithEtag<ConfigResponse>(`/projects/${seg(project)}/config`)
  // 판 0(아직 저장한 적 없음)에는 ETag 가 없다. 서버는 그때 If-Match "v0" 을 받는다.
  return { data, etag: etag ?? `"v${data.version}"` }
}

function errorText(err: unknown): string {
  return err instanceof ApiRequestError ? err.message : t('error.network')
}

/** 글자 레이어가 쓰는 변수 — 편집기에 문구 칸이 있는 것. 색 자리({{…}})에만 쓰이는 변수는 칸이 없어 설정 화면에서 채운다. */
function textLayerVars(doc: TemplateDoc): string[] {
  return doc.layers.flatMap((l) => (l.type === 'text' ? [l.var] : []))
}

/** 템플릿 편집기: 위 막대(조합·되돌리기·저장), 레이어·캔버스·속성 세 칸. 경로의 검색어가 처음 조합이다. */
export function EditorPage({ builtin }: { builtin: boolean }) {
  const params = useParams()
  const p = params.p!
  const name = params.name!
  const id = `${builtin ? 'builtin' : 'project'}/${name}`
  const location = useLocation()
  const [search] = useSearchParams()
  const handOver = builtin ? undefined : (location.state as { draft?: HandOver } | null)?.draft

  // 편집은 불러온 판 위에서 시작하므로 캐시에 남은 옛 판으로 열지 않는다 — 이 화면에서 새로 받은 뒤에 연다.
  const template = useQuery({
    queryKey: queryKeys.templateWithVersion(p, id),
    queryFn: () => loadTemplate(p, id, builtin),
    refetchOnMount: 'always',
  })
  const config = useQuery({ queryKey: queryKeys.configWithEtag(p), queryFn: () => loadConfig(p), refetchOnMount: 'always' })
  const presets = useQuery({ queryKey: queryKeys.presets, queryFn: () => requestList<PresetInfo>('/presets') })
  const registry = useMemo(() => (presets.data ? presetRegistry(presets.data) : null), [presets.data])

  const error = template.error ?? config.error ?? presets.error
  const loaded = template.isFetchedAfterMount && config.isFetchedAfterMount && template.data && config.data && registry
  // 전체 화면 오류는 처음 불러오기에만 쓴다. 한 번 연 뒤(저장 뒤 무효화 등)의 실패로 편집기를 내리면
  // 저장하지 않은 편집·되돌리기 기록·떠나기 확인이 소리 없이 사라진다 — 그때는 배너만 띄운다(Config 화면과 같은 규칙).
  if (!loaded) {
    if (error) {
      return (
        <LoadError
          message={t('editor.notFound', { message: errorText(error) })}
          busy={template.isFetching || config.isFetching || presets.isFetching}
          onRetry={retry}
        />
      )
    }
    return <Loading />
  }
  function retry() {
    if (template.isError) void template.refetch()
    if (config.isError) void config.refetch()
    if (presets.isError) void presets.refetch()
  }

  const serverConfig = config.data.data
  const base = handOver ?? { config: serverConfig.config, savedConfig: serverConfig.config, configVersion: serverConfig.version }
  const { users } = comboUsers(base.config, registry, id)
  const init: EditorInit = {
    template: template.data.doc,
    templateVersion: template.data.version,
    config: base.config,
    savedConfig: base.savedConfig,
    configVersion: base.configVersion,
    combo: fitCombo(base.config, registry, users, {
      profile: search.get('profile'),
      shot: search.get('shot'),
      locale: search.get('locale'),
      device: search.get('device'),
    }),
  }
  return (
    <Editor
      key={id}
      project={p}
      id={id}
      name={name}
      builtin={builtin}
      init={init}
      registry={registry}
      loadError={error ? errorText(error) : null}
      retrying={template.isFetching || config.isFetching || presets.isFetching}
      onRetry={retry}
    />
  )
}

function comboSearch(combo: Combo): URLSearchParams {
  const s = new URLSearchParams()
  if (combo.profile) s.set('profile', combo.profile)
  if (combo.shot) s.set('shot', combo.shot)
  s.set('locale', combo.locale)
  if (combo.device) s.set('device', combo.device)
  return s
}

/** held: 설정에 바뀐 것이 있었는데 템플릿이 실패해 보내지 않았다 — 「변경 없음」 이 아니라 「보류」 로 알린다. */
function resultText(r: SaveResult, held: boolean): string | null {
  const outcome = (o: SaveResult['template'], kind: Kind) =>
    kind === 'config' && held && o === 'skipped' ? t('editor.outcome.held') : t(`editor.outcome.${o}` as StringKey)
  const failed = [r.template, r.config].some((o) => o === 'conflict' || o === 'error')
  const saved = [r.template, r.config].some((o) => o === 'saved')
  if (!failed) return saved ? t('editor.savedAll') : null
  const text = t(saved ? 'editor.savePartial' : 'editor.saveFailed', {
    template: outcome(r.template, 'template'),
    config: outcome(r.config, 'config'),
  })
  return r.message ? `${text} (${r.message})` : text
}

function Editor(props: {
  project: string
  id: string
  name: string
  builtin: boolean
  /** 처음 연 때만 쓴다. 그 뒤 다시 불러온 서버 판은 편집 중인 문서를 바꾸지 않는다. */
  init: EditorInit
  registry: PresetRegistry
  /** 연 뒤 다시 불러오기가 실패한 이유. 편집은 그대로 두고 배너로만 알린다. */
  loadError: string | null
  retrying: boolean
  onRetry: () => void
}) {
  const { project, id, name, builtin, init, registry } = props
  const editor = useEditor({ project, name, init })
  const { state } = editor
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const location = useLocation()
  const [, setSearch] = useSearchParams()
  // 내장 템플릿은 고칠 수 없다. 복제하면 새 경로(프로젝트 템플릿)로 옮겨 가므로 이 편집기는 끝까지 읽기 전용이다.
  const readOnly = builtin
  const [asking, setAsking] = useState(builtin)
  const [result, setResult] = useState<{ r: SaveResult; held: boolean } | null>(null)
  const [compare, setCompare] = useState<{ kind: Kind; doc: TemplateDoc | ProjectConfig; version: number } | null>(null)
  const [compareError, setCompareError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  // 칸을 떠날 때 반영하는 속성 입력 중 아직 반영하지 않은 것. 있으면 저장을 켜 두고, 저장·조합 바꾸기가 먼저 반영한다.
  const [pending] = useState(createPendingEdits)
  const editing = useSyncExternalStore(pending.subscribe, pending.has)
  const [focus, setFocus] = useState<FocusTarget | null>(null)
  const clearFocus = useCallback(() => setFocus(null), [])
  const [uploadError, setUploadError] = useState<string | null>(null)
  // 좁은 화면에서 캔버스와 서버 렌더 중 하나만 보인다. 넓은 화면에서는 둘 다 보인다.
  const [tab, setTab] = useState<'canvas' | 'preview'>('canvas')

  const dirty = state.dirty.template || state.dirty.config
  const unsaved = dirty || editing
  const { users, used } = comboUsers(state.config, registry, id)
  const { combo } = state
  function changeCombo(next: Partial<Combo>) {
    pending.flush()
    const fitted = fitCombo(editor.peek().config, registry, users, { ...combo, ...next })
    editor.setCombo(fitted)
    setSearch(comboSearch(fitted), { replace: true, state: location.state })
  }

  const fonts = useQuery({ queryKey: queryKeys.fonts, queryFn: () => requestList<FontInfo>('/fonts') })
  const sources = useQuery({
    queryKey: queryKeys.sources(project),
    queryFn: () => requestList<SourceInfo>(`/projects/${seg(project)}/sources`),
  })
  const missing = useMemo(() => {
    if (!sources.data) return null
    const index: Record<string, Record<string, string>> = {}
    for (const src of sources.data) (index[src.slot] ??= {})[src.locale] = src.hash
    return missingInputs(state.config, { presets: registry, templates: { [id]: state.template }, sources: index }, id)
  }, [sources.data, state.config, state.template, registry, id])

  const { out } = comboOutput(state.config, registry, combo, state.template)
  const doc: Size = state.template.size ? { w: state.template.size[0], h: state.template.size[1] } : (out ?? { w: 1000, h: 1000 })
  const vars = useMemo(() => comboVars(state.config, combo), [state.config, combo])
  const mapping = useMemo(() => comboSources(state.config, combo), [state.config, combo])

  async function uploadAsset(file: File): Promise<string | null> {
    setUploadError(null)
    try {
      const info = await request<AssetInfo>('PUT', `/projects/${seg(project)}/assets`, { bytes: file })
      void queryClient.invalidateQueries({ queryKey: queryKeys.assets(project) })
      return info.hash
    } catch (err) {
      setUploadError(t('editor.uploadFailed', { message: errorText(err) }))
      return null
    }
  }

  async function addAsset(file: File, at?: { x: number; y: number }) {
    const hash = await uploadAsset(file)
    if (!hash) return
    editor.apply((s) => addLayer(s, assetLayer(hash, file.name, at ?? { x: doc.w / 2, y: doc.h / 2 }, doc)), t('editor.addLabel'))
  }

  /** 비어 있는 조합으로 옮기고 빈 입력에 포커스한다. 문구가 비었으면 그 변수의 글자 레이어, 아니면 그 자리의 그림 레이어. */
  function jumpTo(m: MissingCombo) {
    changeCombo({ profile: m.profile, shot: m.shot ?? undefined, locale: m.locale, device: m.device ?? undefined })
    const layers = state.template.layers
    let index = -1
    let target: FocusTarget = 'text'
    for (const v of m.vars) {
      index = layers.findIndex((l) => l.type === 'text' && l.var === v)
      if (index >= 0) break
    }
    if (index < 0) {
      target = 'capture'
      for (const slot of m.slots) {
        index = layers.findIndex((l) => (l.type === 'image' || l.type === 'device-frame') && l.slot === slot)
        if (index >= 0) break
      }
    }
    if (index < 0) return
    editor.apply((s) => ({ ...s, selection: [index] }), t('editor.layers'))
    setFocus(target)
  }

  /** 템플릿이 바뀌었으면 쓰는 곳과 비어 있는 조합을 보여 주고 확인받은 뒤 저장한다. 문구만 바뀌었으면 바로 저장한다. */
  function requestSave() {
    pending.flush()
    const now = editor.peek().dirty
    if (now.template) setConfirming(true)
    else if (now.config) void save()
  }

  async function save() {
    setConfirming(false)
    setCompare(null)
    const configDirty = editor.peek().dirty.config
    const r = await editor.save()
    setResult({ r, held: configDirty })
    if (r.template !== 'saved' && r.config !== 'saved') return
    void queryClient.invalidateQueries({ queryKey: queryKeys.project(project) })
    // 넘겨받은 설정 초안을 저장했으면 지운다 — 새로고침이 저장한 초안을 다시 dirty 로 열지 않게.
    if (r.config === 'saved' && location.state) void navigate({ search: location.search }, { replace: true, state: null })
  }

  async function openCompare(kind: Kind) {
    setCompareError(null)
    try {
      if (kind === 'template') {
        const loaded = await loadTemplate(project, id, false)
        setCompare({ kind, doc: loaded.doc, version: loaded.version ?? 0 })
      } else {
        const loaded = await loadConfig(project)
        setCompare({ kind, doc: loaded.data.config, version: loaded.data.version })
      }
    } catch (err) {
      setCompareError(errorText(err))
    }
  }

  function resolve(keep: 'mine' | 'server') {
    if (!compare) return
    editor.rebase(compare.kind, { doc: compare.doc, version: compare.version }, keep)
    setCompare(null)
    setResult(null)
  }

  const message = result && resultText(result.r, result.held)
  const saveFailed = result !== null && [result.r.template, result.r.config].some((o) => o === 'conflict' || o === 'error')

  return (
    <PendingEditsContext value={pending}>
      <div className="flex min-w-0 flex-col gap-4">
        <Toolbar label={t('editor.toolbar')} size="sm" className="justify-between gap-3 border-b border-ui-border pb-3">
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <Button color="neutral" href={`/p/${seg(project)}/templates`} startIcon={<SystemIcon name="chevronLeft" />}>
              {t('editor.back')}
            </Button>
            <span className="font-mono wrap-anywhere">{id}</span>
            {readOnly && <Tag tone="none">{t('editor.readOnly')}</Tag>}
            {unsaved && <Tag tone="wait">{t('editor.dirty')}</Tag>}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <ComboPicker config={state.config} registry={registry} users={users} combo={combo} onChange={changeCombo} />
            {!readOnly && (
              <ToolbarGroup>
                <IconButton
                  label={t('editor.undo')}
                  tooltip={editor.undoLabel ? t('editor.undoWhat', { label: editor.undoLabel }) : undefined}
                  icon={<SystemIcon name="undo" />}
                  disabled={!editor.canUndo}
                  onClick={editor.undo}
                />
                <IconButton
                  label={t('editor.redo')}
                  tooltip={editor.redoLabel ? t('editor.redoWhat', { label: editor.redoLabel }) : undefined}
                  icon={<SystemIcon name="redo" />}
                  disabled={!editor.canRedo}
                  onClick={editor.redo}
                />
                <Button disabled={!unsaved} loading={editor.saving} onClick={requestSave}>
                  {t('editor.save')}
                </Button>
              </ToolbarGroup>
            )}
          </div>
        </Toolbar>

        <p className="m-0 text-sub text-ui-muted">{used ? t('editor.usedBy', { users: usageText(users) }) : t('editor.unusedPick')}</p>
        {readOnly && !asking && <p className="m-0 text-sub text-ui-muted">{t('editor.readOnlyHint')}</p>}

        {props.loadError && (
          <Alert
            color="danger"
            live="assertive"
            aria-label={t('editor.reloadFailedLabel')}
            action={
              <Button size="sm" color="neutral" loading={props.retrying} onClick={props.onRetry}>
                {t('config.retry')}
              </Button>
            }
          >
            {t('editor.reloadFailed', { message: props.loadError })}
          </Alert>
        )}

        {message && (
          <Alert live="polite" color={saveFailed ? 'warn' : 'success'}>
            {message}
          </Alert>
        )}

        {(['template', 'config'] as const).map((kind) =>
          kind in editor.conflicts ? (
            <ConflictBanner key={kind} kind={kind} version={editor.conflicts[kind] ?? null} onCompare={() => void openCompare(kind)} />
          ) : null,
        )}
        {compareError && (
          <Alert color="danger" live="assertive">
            {compareError}
          </Alert>
        )}
        {compare && (
          <Compare
            kind={compare.kind}
            version={compare.version}
            server={compare.doc}
            mine={compare.kind === 'template' ? state.template : state.config}
            onKeepMine={() => resolve('mine')}
            onUseServer={() => resolve('server')}
          />
        )}

        {uploadError && (
          <Alert color="danger" live="assertive">
            {uploadError}
          </Alert>
        )}

        <SegmentedControl
          aria-label={t('editor.views')}
          equalWidth
          className="md:hidden"
          value={tab}
          onChange={(key) => setTab(key as 'canvas' | 'preview')}
        >
          <Segment value="canvas">{t('editor.tabCanvas')}</Segment>
          <Segment value="preview">{t('editor.tabPreview')}</Segment>
        </SegmentedControl>

        {/* 세 칸이 나란히 못 서는 폭(theme.css 의 editor-mid)에서는 속성을 레이어 아래에 두고, 캔버스는 스크롤해도 옆에 남긴다. */}
        <div className="@container/editor">
          <div className="flex min-h-[560px] flex-wrap overflow-clip rounded-ui-lg border border-ui-border editor-mid:grid editor-mid:grid-cols-[260px_minmax(0,1fr)] editor-mid:grid-rows-[auto_1fr]">
            <LayersPanel
              editor={editor}
              readOnly={readOnly}
              doc={doc}
              font={fonts.data?.[0]?.name ?? 'Pretendard'}
              onAssetFile={(file) => void addAsset(file)}
            />
            <Canvas
              project={project}
              editor={editor}
              registry={registry}
              readOnly={readOnly}
              narrowHidden={tab !== 'canvas'}
              onDropFile={(file, at) => void addAsset(file, at)}
            />
            <div className="flex min-w-0 flex-[1_1_280px] flex-col gap-4 bg-ui-sunken p-4 md:max-w-[340px] md:border-l md:border-ui-border editor-mid:col-start-1 editor-mid:border-t editor-mid:border-r editor-mid:border-l-0">
              <PropsPanel
                project={project}
                editor={editor}
                readOnly={readOnly}
                focus={focus}
                onFocused={clearFocus}
                uploadAsset={uploadAsset}
              />
              <PreviewPane
                project={project}
                template={state.template}
                combo={combo}
                vars={vars}
                sources={mapping}
                narrowHidden={tab !== 'preview'}
              />
            </div>
          </div>
        </div>

        {used && missing && missing.length > 0 && (
          <MissingPanel project={project} items={missing} layerVars={textLayerVars(state.template)} onPick={jumpTo} />
        )}

        {confirming && (
          <ConfirmDialog
            isOpen
            title={t('editor.confirmTitle')}
            description={used ? t('editor.confirmUsers', { users: usageText(users) }) : t('editor.confirmUnused')}
            confirmLabel={t('editor.confirmYes')}
            cancelLabel={t('editor.confirmNo')}
            onConfirm={() => void save()}
            onOpenChange={() => setConfirming(false)}
          >
            {missing && missing.length > 0 ? (
              <Alert color="warn" title={t('editor.confirmMissing', { n: missing.length })}>
                {t('editor.confirmMissingHint')}
              </Alert>
            ) : null}
          </ConfirmDialog>
        )}

        {asking && (
          <DuplicateDialog
            project={project}
            name={name}
            template={state.template}
            combo={used && combo.profile ? combo : null}
            onDone={(newName) => {
              const draft = used && combo.profile ? setTemplateAt(state.config, combo, `project/${newName}`) : null
              void queryClient.invalidateQueries({ queryKey: queryKeys.templates(project) })
              const handOver: HandOver | null = draft && { config: draft, savedConfig: state.config, configVersion: state.configVersion }
              void navigate(`${editorPath(project, `project/${newName}`)}?${comboSearch(combo)}`, {
                replace: true,
                state: handOver ? { draft: handOver } : null,
              })
            }}
            onDecline={() => setAsking(false)}
          />
        )}

        <LeaveGuard dirty={unsaved} body={t('editor.leaveBody')} />
      </div>
    </PendingEditsContext>
  )
}

function ComboPicker(props: {
  config: ProjectConfig
  registry: PresetRegistry
  users: { profile: string; shots: string[] | null }[]
  combo: Combo
  onChange: (next: Partial<Combo>) => void
}) {
  const { config, registry, users, combo, onChange } = props
  const shots = users.find((u) => u.profile === combo.profile)?.shots ?? null
  const locales = combo.profile ? comboLocales(config, registry, combo.profile) : []
  const devices = combo.profile ? comboDevices(config, registry, combo.profile) : []
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select
        label={t('editor.profile')}
        value={combo.profile}
        options={users.map((u) => u.profile)}
        onChange={(v) => onChange({ profile: v })}
      />
      {shots && <Select label={t('editor.shot')} value={combo.shot ?? ''} options={shots} onChange={(v) => onChange({ shot: v })} />}
      {locales.length > 0 && (
        <Select label={t('editor.locale')} value={combo.locale} options={locales} onChange={(v) => onChange({ locale: v })} />
      )}
      {devices.length > 0 && (
        <Select label={t('editor.device')} value={combo.device ?? ''} options={devices} onChange={(v) => onChange({ device: v })} />
      )}
    </div>
  )
}

function Select({ label, value, options, onChange }: { label: string; value: string; options: string[]; onChange: (v: string) => void }) {
  return (
    <label className="flex items-center gap-1.5 text-sub text-ui-muted">
      {label}
      <NativeSelect value={value} onChange={(e) => onChange(e.target.value)}>
        {options.length === 0 && <option value="">{t('editor.noProfile')}</option>}
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </NativeSelect>
    </label>
  )
}

function ConflictBanner({ kind, version, onCompare }: { kind: Kind; version: number | null; onCompare: () => void }) {
  const what = t(`editor.what.${kind}`)
  return (
    <Alert
      color="warn"
      live="assertive"
      aria-label={t('editor.conflictLabel', { what })}
      action={
        <Button size="sm" color="neutral" onClick={onCompare}>
          {t('editor.compare')}
        </Button>
      }
    >
      {version === null ? t('editor.conflictUnknown', { what }) : t('editor.conflict', { what, v: version })}
    </Alert>
  )
}

function Compare(props: { kind: Kind; version: number; server: unknown; mine: unknown; onKeepMine: () => void; onUseServer: () => void }) {
  const { kind, version, server, mine, onKeepMine, onUseServer } = props
  return (
    <Panel title={t('editor.compareTitle', { what: t(`editor.what.${kind}`) })} bodyClassName="flex flex-col gap-4">
      <p className="m-0 text-ui-muted">{t('editor.compareHint', { v: version })}</p>
      <div className="flex flex-wrap gap-4">
        <JsonPane label={t('editor.serverDoc', { v: version })} doc={server} />
        <JsonPane label={t('editor.myDoc')} doc={mine} />
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <Button color="neutral" onClick={onUseServer}>
          {t('editor.useServer')}
        </Button>
        <Button onClick={onKeepMine}>{t('editor.keepMine')}</Button>
      </div>
    </Panel>
  )
}

function DuplicateDialog(props: {
  project: string
  name: string
  template: TemplateDoc
  combo: Combo | null
  onDone: (name: string) => void
  onDecline: () => void
}) {
  const { project, name, template, combo, onDone, onDecline } = props
  const [typed, setTyped] = useState<string | null>(null)
  // 저장하지 않고 떠난 복제본이 남아 있으면 같은 기본 이름이 거부된다. 목록을 받으면 빈 이름으로 바꾼다(사람이 친 뒤에는 그대로).
  const templates = useQuery({
    queryKey: queryKeys.templates(project),
    queryFn: () => requestList<TemplateInfo>(`/projects/${seg(project)}/templates`),
  })
  const newName = typed ?? copyName(name, templates.data?.filter((x) => !x.builtin).map((x) => x.name) ?? [])
  const [problem, setProblem] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function submit() {
    setError(null)
    if (!SLOT_PATTERN.test(newName)) return setProblem(t('templates.nameInvalid'))
    setProblem(null)
    setPending(true)
    try {
      await request('PUT', `/projects/${seg(project)}/templates/${seg(newName)}`, { body: template, headers: { 'If-None-Match': '*' } })
      onDone(newName)
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 412) setProblem(t('templates.nameTaken'))
      else setError(errorText(err))
      setPending(false)
    }
  }

  const where = combo
    ? combo.shot
      ? t('editor.whereShot', { profile: combo.profile, shot: combo.shot })
      : t('editor.whereProfile', { profile: combo.profile })
    : null
  return (
    <FormDialog
      title={t('editor.duplicateTitle')}
      submitLabel={t('editor.duplicateYes')}
      cancelLabel={t('editor.duplicateNo')}
      busy={pending}
      error={error}
      onSubmit={() => void submit()}
      onClose={onDecline}
    >
      <p className="m-0 text-ui-muted">{where ? t('editor.duplicateBody', { where }) : t('editor.duplicateBodyUnused')}</p>
      <Field label={t('editor.duplicateName')} isInvalid={problem !== null} errorMessage={problem && <FieldError>{problem}</FieldError>}>
        <TextInput
          autoFocus
          autoComplete="off"
          spellCheck={false}
          value={newName}
          onChange={(e) => setTyped(e.target.value)}
          className="w-full"
        />
      </Field>
    </FormDialog>
  )
}
