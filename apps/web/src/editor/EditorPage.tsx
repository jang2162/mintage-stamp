import {
  SLOT_PATTERN,
  type ConfigResponse,
  type Layer,
  type PresetInfo,
  type PresetRegistry,
  type ProjectConfig,
  type TemplateDoc,
} from '@mintage/core/light'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useMemo, useState, type FormEvent } from 'react'
import { Link, useBlocker, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'

import { ApiRequestError, request, requestWithEtag } from '../api.ts'
import { Dialog } from '../components/Dialog.tsx'
import { Tag } from '../components/Tag.tsx'
import { JsonPane } from '../config/JsonEditor.tsx'
import { editorPath, queryKeys, seg, templatePath, usageText } from '../queries.ts'
import { presetRegistry } from '../registry.ts'
import { t, type StringKey } from '../strings.ts'
import { comboDevices, comboLocales, comboUsers, fitCombo } from './combo.ts'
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
  const presets = useQuery({ queryKey: queryKeys.presets, queryFn: () => request<PresetInfo[]>('GET', '/presets') })
  const registry = useMemo(() => (presets.data ? presetRegistry(presets.data) : null), [presets.data])

  const error = template.error ?? config.error ?? presets.error
  const loaded = template.isFetchedAfterMount && config.isFetchedAfterMount && template.data && config.data && registry
  // 전체 화면 오류는 처음 불러오기에만 쓴다. 한 번 연 뒤(저장 뒤 무효화 등)의 실패로 편집기를 내리면
  // 저장하지 않은 편집·되돌리기 기록·떠나기 확인이 소리 없이 사라진다 — 그때는 배너만 띄운다(Config 화면과 같은 규칙).
  if (!loaded) {
    if (error) {
      return (
        <p role="alert" className="m-0 text-danger">
          {t('editor.notFound', { message: errorText(error) })}
        </p>
      )
    }
    return <p className="m-0 text-muted">{t('page.loading')}</p>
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

/** held: 설정에 바뀐 것이 있었는데 템플릿이 실패해 보내지 않았다(R79) — 「바뀐 것 없음」 이 아니라 「보류」 로 알린다. */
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

  const dirty = state.dirty.template || state.dirty.config
  const { users, used } = comboUsers(state.config, registry, id)
  const { combo } = state

  // 앱 안 이동: 경로가 바뀔 때만 묻는다(조합을 바꾸는 검색어 변경은 이 편집기 안이다).
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname)
  // 탭 닫기·새로고침: 브라우저가 자기 문구로 묻는다.
  useEffect(() => {
    if (!dirty) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [dirty])

  function changeCombo(next: Partial<Combo>) {
    const fitted = fitCombo(state.config, registry, users, { ...combo, ...next })
    editor.setCombo(fitted)
    setSearch(comboSearch(fitted), { replace: true, state: location.state })
  }

  async function save() {
    setCompare(null)
    const configDirty = state.dirty.config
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

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div
        role="toolbar"
        aria-label={t('editor.toolbar')}
        className="flex flex-wrap items-center justify-between gap-3 border-b border-divider pb-3"
      >
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <Link to={`/p/${seg(project)}/templates`} className="btn min-h-[36px] px-3 text-[13px] text-fg">
            {t('editor.back')}
          </Link>
          <span className="font-mono text-[15px] break-all">{id}</span>
          {readOnly && <Tag tone="none">{t('editor.readOnly')}</Tag>}
          {dirty && <Tag tone="wait">{t('editor.dirty')}</Tag>}
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <ComboPicker config={state.config} registry={registry} users={users} combo={combo} onChange={changeCombo} />
          {!readOnly && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="btn"
                disabled={!editor.canUndo}
                title={editor.undoLabel ? t('editor.undoWhat', { label: editor.undoLabel }) : undefined}
                onClick={editor.undo}
              >
                ↶ <span className="sr-only">{t('editor.undo')}</span>
              </button>
              <button
                type="button"
                className="btn"
                disabled={!editor.canRedo}
                title={editor.redoLabel ? t('editor.redoWhat', { label: editor.redoLabel }) : undefined}
                onClick={editor.redo}
              >
                ↷ <span className="sr-only">{t('editor.redo')}</span>
              </button>
              <button type="button" className="btn btn-primary" disabled={!dirty || editor.saving} onClick={() => void save()}>
                {editor.saving ? t('editor.saving') : t('editor.save')}
              </button>
            </div>
          )}
        </div>
      </div>

      {used ? (
        <details className="text-[13px] text-muted">
          <summary className="cursor-pointer">{t('editor.usedBy', { users: usageText(users) })}</summary>
        </details>
      ) : (
        <p className="m-0 text-[13px] text-muted">{t('editor.unusedPick')}</p>
      )}
      {readOnly && !asking && <p className="m-0 text-[13px] text-muted">{t('editor.readOnlyHint')}</p>}

      {props.loadError && (
        <div
          role="alert"
          aria-label={t('editor.reloadFailedLabel')}
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-danger-bg px-4 py-3 text-[13px] text-danger"
        >
          <span>{t('editor.reloadFailed', { message: props.loadError })}</span>
          <button type="button" className="btn" onClick={props.onRetry} disabled={props.retrying}>
            {t('config.retry')}
          </button>
        </div>
      )}

      {message && (
        <p role="status" className="m-0 rounded-lg bg-panel px-3 py-2 text-[13px]">
          {message}
        </p>
      )}

      {(['template', 'config'] as const).map((kind) =>
        kind in editor.conflicts ? (
          <ConflictBanner key={kind} kind={kind} version={editor.conflicts[kind] ?? null} onCompare={() => void openCompare(kind)} />
        ) : null,
      )}
      {compareError && (
        <p role="alert" className="m-0 rounded-lg bg-danger-bg px-3 py-2 text-danger">
          {compareError}
        </p>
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

      <div className="flex min-h-[560px] flex-wrap overflow-hidden rounded-xl border border-divider">
        <LayerList
          layers={state.template.layers}
          selection={state.selection}
          readOnly={readOnly}
          onSelect={(selection) => editor.apply((s) => ({ ...s, selection }), t('editor.layers'))}
          onDelete={() =>
            editor.apply(
              (s) => ({
                ...s,
                template: { ...s.template, layers: s.template.layers.filter((_, i) => !s.selection.includes(i)) },
                selection: [],
              }),
              t('editor.deleteLabel'),
            )
          }
        />
        <CanvasPlaceholder template={state.template} />
        <section
          aria-label={t('editor.props')}
          className="box-border flex min-w-0 flex-[1_1_280px] flex-col gap-3.5 border-l border-divider bg-[#111827] p-4 md:max-w-[320px]"
        >
          <h2 className="m-0 text-sm font-semibold">{t('editor.props')}</h2>
          {state.selection.length === 1 && state.template.layers[state.selection[0]!] ? (
            <JsonPane label={layerLabel(state.template.layers[state.selection[0]!]!)} doc={state.template.layers[state.selection[0]!]} />
          ) : (
            <p className="m-0 text-[13px] text-muted">{t('editor.pickLayer')}</p>
          )}
        </section>
      </div>

      {asking && (
        <DuplicateDialog
          project={project}
          id={id}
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

      {blocker.state === 'blocked' && (
        <Dialog title={t('editor.leaveTitle')} onClose={() => blocker.reset()}>
          <p className="m-0 text-[13px] text-muted">{t('editor.leaveBody')}</p>
          <div className="flex justify-end gap-2.5">
            <button type="button" className="btn" onClick={() => blocker.reset()}>
              {t('editor.stay')}
            </button>
            <button type="button" className="btn btn-danger" onClick={() => blocker.proceed()}>
              {t('editor.leave')}
            </button>
          </div>
        </Dialog>
      )}
    </div>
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
  const id = useId()
  return (
    <span className="flex items-center gap-1.5 text-[13px] text-soft">
      <label htmlFor={id}>{label}</label>
      <select id={id} className="field min-h-[36px] py-1 font-mono" value={value} onChange={(e) => onChange(e.target.value)}>
        {options.length === 0 && <option value="">{t('editor.noProfile')}</option>}
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </span>
  )
}

function ConflictBanner({ kind, version, onCompare }: { kind: Kind; version: number | null; onCompare: () => void }) {
  const what = t(`editor.what.${kind}`)
  return (
    <div
      role="alert"
      aria-label={t('editor.conflictLabel', { what })}
      className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[#b45309] bg-[#451a03] px-4 py-3 text-[13px] text-wait"
    >
      <span>{version === null ? t('editor.conflictUnknown', { what }) : t('editor.conflict', { what, v: version })}</span>
      <button type="button" className="btn" onClick={onCompare}>
        {t('editor.compare')}
      </button>
    </div>
  )
}

function Compare(props: { kind: Kind; version: number; server: unknown; mine: unknown; onKeepMine: () => void; onUseServer: () => void }) {
  const { kind, version, server, mine, onKeepMine, onUseServer } = props
  const title = t('editor.compareTitle', { what: t(`editor.what.${kind}`) })
  return (
    <section aria-label={title} className="card box-border flex flex-col gap-3 p-5">
      <h2 className="m-0 text-sm">{title}</h2>
      <p className="m-0 text-[13px] leading-relaxed text-muted">{t('editor.compareHint', { v: version })}</p>
      <div className="flex flex-wrap gap-4">
        <JsonPane label={t('editor.serverDoc', { v: version })} doc={server} />
        <JsonPane label={t('editor.myDoc')} doc={mine} />
      </div>
      <div className="flex flex-wrap justify-end gap-2.5">
        <button type="button" className="btn" onClick={onUseServer}>
          {t('editor.useServer')}
        </button>
        <button type="button" className="btn btn-primary" onClick={onKeepMine}>
          {t('editor.keepMine')}
        </button>
      </div>
    </section>
  )
}

function layerLabel(layer: Layer): string {
  const kind = t(`editor.layer.${layer.type}`)
  // 시안처럼 「종류 · 이름」. 이름이 없으면 변수·자리 이름으로 가린다.
  if (layer.name) return `${kind} · ${layer.name}`
  if (layer.type === 'text') return `${kind} · ${layer.var}`
  if (layer.type === 'device-frame' || (layer.type === 'image' && layer.slot)) return `${kind} · ${layer.slot}`
  return kind
}

/** 레이어 목록의 뼈대. 위가 앞이라 문서 순서를 뒤집어 보인다. */
function LayerList(props: {
  layers: Layer[]
  selection: number[]
  readOnly: boolean
  onSelect: (selection: number[]) => void
  onDelete: () => void
}) {
  const { layers, selection, readOnly, onSelect, onDelete } = props
  const order = layers.map((layer, i) => ({ layer, i })).reverse()
  return (
    <section
      aria-label={t('editor.layers')}
      className="box-border flex min-w-0 flex-[1_1_220px] flex-col gap-1 border-r border-divider bg-[#111827] px-2.5 py-3.5 md:max-w-[250px]"
    >
      <div className="flex items-center justify-between px-1.5 pb-2">
        <h2 className="m-0 text-sm font-semibold">{t('editor.layers')}</h2>
        <span className="text-xs text-muted">{t('editor.frontFirst')}</span>
      </div>
      {layers.length === 0 && <p className="m-0 px-1.5 text-[13px] text-muted">{t('editor.noLayers')}</p>}
      {order.map(({ layer, i }) => (
        <button
          key={i}
          type="button"
          aria-pressed={selection.includes(i)}
          onClick={(e) => onSelect(e.shiftKey ? toggle(selection, i) : [i])}
          className={`nav-link cursor-pointer border-0 bg-transparent text-left font-[inherit] ${selection.includes(i) ? 'bg-panel text-fg shadow-[inset_0_0_0_1px_var(--color-accent)]' : ''}`}
        >
          {layerLabel(layer)}
        </button>
      ))}
      {!readOnly && selection.length > 0 && (
        <button type="button" className="btn btn-danger mt-2" onClick={onDelete}>
          {t('editor.deleteSelected')}
        </button>
      )}
    </section>
  )
}

const toggle = (list: number[], i: number) => (list.includes(i) ? list.filter((x) => x !== i) : [...list, i])

/** 캔버스 자리. 템플릿 좌표계의 비율만 그린다. */
function CanvasPlaceholder({ template }: { template: TemplateDoc }) {
  const [w, h] = template.size ?? [0, 0]
  return (
    <section
      aria-label={t('editor.canvas')}
      // 시안의 점 격자 배경. 캔버스(Task 6)가 이 칸을 채운다.
      className="box-border flex min-w-0 flex-[999_1_480px] items-center justify-center bg-bg bg-[radial-gradient(var(--color-divider)_1px,transparent_1px)] bg-size-[20px_20px] p-7"
    >
      <div
        className="flex max-h-[60vh] max-w-full items-center justify-center rounded border border-dashed border-line-strong text-xs text-muted"
        style={
          w > 0 && h > 0 ? { aspectRatio: `${w} / ${h}`, height: h >= w ? '60vh' : 'auto', width: w > h ? '100%' : 'auto' } : undefined
        }
      >
        {w > 0 && h > 0 ? t('editor.canvasSize', { w, h }) : t('templates.sizeUnknown')}
      </div>
    </section>
  )
}

function DuplicateDialog(props: {
  project: string
  id: string
  name: string
  template: TemplateDoc
  combo: Combo | null
  onDone: (name: string) => void
  onDecline: () => void
}) {
  const { project, id, name, template, combo, onDone, onDecline } = props
  const inputId = useId()
  const [newName, setNewName] = useState(`${name}-copy`)
  const [problem, setProblem] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!SLOT_PATTERN.test(newName)) return setProblem(t('templates.nameInvalid'))
    setProblem(null)
    setPending(true)
    try {
      await request('PUT', `/projects/${seg(project)}/templates/${seg(newName)}`, { body: template, headers: { 'If-None-Match': '*' } })
      onDone(newName)
    } catch (err) {
      setProblem(err instanceof ApiRequestError && err.status === 412 ? t('templates.nameTaken') : errorText(err))
      setPending(false)
    }
  }

  const where = combo
    ? combo.shot
      ? t('editor.whereShot', { profile: combo.profile, shot: combo.shot })
      : t('editor.whereProfile', { profile: combo.profile })
    : null
  return (
    <Dialog title={t('editor.duplicateTitle')} onClose={onDecline}>
      <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-4">
        <p className="m-0 text-[13px] leading-relaxed text-muted">
          {where ? t('editor.duplicateBody', { id, where }) : t('editor.duplicateBodyUnused', { id })}
        </p>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={inputId} className="text-[13px] text-soft">
            {t('editor.duplicateName')}
          </label>
          <input
            id={inputId}
            className="field font-mono"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            aria-invalid={problem !== null}
          />
          {problem && (
            <p role="alert" className="m-0 text-[13px] text-danger">
              {problem}
            </p>
          )}
        </div>
        <div className="flex justify-end gap-2.5">
          <button type="button" className="btn" onClick={onDecline}>
            {t('editor.duplicateNo')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={pending}>
            {t('editor.duplicateYes')}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
