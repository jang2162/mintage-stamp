import {
  profileTemplateId,
  requiredSourceSlots,
  SLOT_PATTERN,
  type ConfigResponse,
  type Preset,
  type PresetInfo,
  type PresetRegistry,
  type ProjectConfig,
  type SourceInfo,
  type SourceVersionInfo,
  type TemplateDoc,
} from '@mintage/core/light'
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useState, type DragEvent, type FormEvent } from 'react'
import { useParams } from 'react-router'

import { apiUrl, ApiRequestError, request } from '../api.ts'
import { Dialog } from '../components/Dialog.tsx'
import { Tag } from '../components/Tag.tsx'
import { formatSize, formatTime, shortHash, typeLabel } from '../format.ts'
import { queryKeys, seg, templatePath } from '../queries.ts'
import { t } from '../strings.ts'

/** 공통 판(언어 없이 올린 원본)의 locale. 서버와 같은 값이다. */
const COMMON = '*'

type UploadResult = SourceInfo & { created: boolean }

type Row = { slot: string; profiles: string[]; byLocale: Map<string, SourceInfo> }

function toRegistry(list: PresetInfo[]): PresetRegistry {
  const byId = new Map<string, Preset>(list.map((p) => [p.id, p]))
  return { get: (id) => byId.get(id), list: () => [...byId.values()] }
}

/** 설정의 프로필이 쓰는 템플릿 id(builtin/… 또는 project/…). 생성기가 읽는 자리를 알려면 이 문서들이 필요하다. */
function usedTemplateIds(config: ProjectConfig, presets: PresetRegistry): string[] {
  const ids = new Set<string>()
  for (const profile of Object.values(config.profiles)) {
    const preset = presets.get(profile.preset)
    const id = preset ? profileTemplateId(profile, preset) : null
    if (id !== null) ids.add(id)
  }
  return [...ids].sort()
}

/** 설정이 필요로 하는 자리(전개와 같은 core 규칙) ∪ 올라온 자리, 이름순. */
function buildRows(required: { slot: string; profiles: string[] }[], sources: SourceInfo[]): Row[] {
  const refs = new Map(required.map((r) => [r.slot, r.profiles]))
  const rows = new Map<string, Row>()
  const row = (slot: string) => {
    let r = rows.get(slot)
    if (!r) rows.set(slot, (r = { slot, profiles: refs.get(slot) ?? [], byLocale: new Map() }))
    return r
  }
  for (const slot of refs.keys()) row(slot)
  for (const s of sources) row(s.slot).byLocale.set(s.locale, s)
  return [...rows.values()].sort((a, b) => a.slot.localeCompare(b.slot))
}

/** 열: 공통, 설정의 언어(기본 언어 먼저), 설정에는 없지만 판이 올라온 언어. */
function buildLocales(config: ProjectConfig, sources: SourceInfo[]): string[] {
  const configured = [config.defaultLocale, ...config.locales.filter((l) => l !== config.defaultLocale)]
  const extra = [...new Set(sources.map((s) => s.locale))].filter((l) => l !== COMMON && !configured.includes(l)).sort()
  return [COMMON, ...configured, ...extra]
}

function localeLabel(locale: string, defaultLocale: string): string {
  if (locale === COMMON) return t('sources.common')
  return locale === defaultLocale ? t('sources.defaultLocale', { locale }) : locale
}

function blobUrl(p: string, hash: string): string {
  return apiUrl(`/projects/${seg(p)}/blobs/${hash}`)
}

/** 원본: 자리 × 언어 표, 고른 칸의 미리보기·올리기·판 이력·자리 지우기. */
export function Sources() {
  const p = useParams().p!
  const queryClient = useQueryClient()
  const [selected, setSelected] = useState<{ slot: string; locale: string } | null>(null)
  const [newSlot, setNewSlot] = useState(false)

  const config = useQuery({
    queryKey: queryKeys.config(p),
    queryFn: () => request<ConfigResponse>('GET', `/projects/${seg(p)}/config`),
  })
  const sources = useQuery({
    queryKey: queryKeys.sources(p),
    queryFn: () => request<SourceInfo[]>('GET', `/projects/${seg(p)}/sources`),
  })

  const presetList = useQuery({
    queryKey: queryKeys.presets,
    queryFn: () => request<PresetInfo[]>('GET', '/presets'),
  })
  const registry = presetList.data ? toRegistry(presetList.data) : null
  const templateIds = config.data && registry ? usedTemplateIds(config.data.config, registry) : []
  // 읽지 못한 템플릿(지워진 project/… 등)은 전개가 그 산출물의 오류로 알리므로 여기서는 자리 없이 지나간다.
  const templateDocs = useQueries({
    queries: templateIds.map((id) => ({
      queryKey: queryKeys.templateDoc(p, id),
      queryFn: () => request<TemplateDoc>('GET', templatePath(p, id)),
    })),
  })

  // 올리기·지우기는 개요의 수와 목록 카드도 바꾼다.
  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.projects })

  const error = config.error ?? sources.error ?? presetList.error
  const ready = config.data && sources.data && registry && templateDocs.every((q) => !q.isPending)
  const cfg = config.data?.config
  const templates: Record<string, TemplateDoc> = {}
  templateIds.forEach((id, i) => {
    const doc = templateDocs[i]?.data
    if (doc) templates[id] = doc
  })
  const rows = ready ? buildRows(requiredSourceSlots(config.data.config, registry, templates), sources.data) : []
  const locales = ready ? buildLocales(config.data.config, sources.data) : []
  const selectedRow = selected && rows.find((r) => r.slot === selected.slot)

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="font-mono text-[13px] text-muted">{p}</div>
          <h1 className="mt-1.5 mb-0 text-[26px] font-semibold">{t('nav.sources')}</h1>
          {cfg && <p className="mt-1.5 mb-0 text-muted">{t('sources.intro', { locale: cfg.defaultLocale })}</p>}
        </div>
        <button type="button" className="btn btn-primary" disabled={!ready} onClick={() => setNewSlot(true)}>
          {t('sources.newSlot')}
        </button>
      </header>

      {!ready && !error && <p className="m-0 text-muted">{t('page.loading')}</p>}
      {error && (
        <p role="alert" className="m-0 text-danger">
          {error.message}
        </p>
      )}

      {ready && cfg && (
        <div className="flex flex-wrap items-start gap-5">
          <section className="card relative box-border min-w-0 flex-[3_1_600px] overflow-x-auto p-5">
            {rows.length === 0 ? (
              <p className="m-0 text-muted">{t('sources.empty')}</p>
            ) : (
              <table className="w-full min-w-[560px] border-separate border-spacing-3 text-left">
                <caption className="sr-only">{t('sources.table')}</caption>
                <thead>
                  <tr>
                    <th scope="col" className="w-[170px] text-xs font-normal text-muted">
                      {t('sources.slot')}
                    </th>
                    {locales.map((l) => (
                      <th key={l} scope="col" className="text-xs font-normal text-muted">
                        {localeLabel(l, cfg.defaultLocale)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.slot}>
                      <th scope="row" className="align-top font-normal">
                        <SlotHeader row={row} />
                      </th>
                      {locales.map((l) => (
                        <td key={l} className="align-top">
                          <Cell
                            project={p}
                            row={row}
                            locale={l}
                            defaultLocale={cfg.defaultLocale}
                            selected={selected?.slot === row.slot && selected.locale === l}
                            onSelect={() => setSelected({ slot: row.slot, locale: l })}
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <SelectedPanel
            key={selected ? `${selected.slot}\u0000${selected.locale}` : ''}
            project={p}
            selection={selected && selectedRow ? { ...selected, row: selectedRow } : null}
            defaultLocale={cfg.defaultLocale}
            onChanged={refresh}
            onDeleted={() => {
              setSelected(null)
              void refresh()
            }}
          />
        </div>
      )}

      {newSlot && cfg && (
        <NewSlotDialog
          project={p}
          locales={locales}
          defaultLocale={cfg.defaultLocale}
          onClose={() => setNewSlot(false)}
          onUploaded={(slot, locale) => {
            setNewSlot(false)
            setSelected({ slot, locale })
            void refresh()
          }}
        />
      )}
    </>
  )
}

function SlotHeader({ row }: { row: Row }) {
  const missing = row.profiles.length > 0 && row.byLocale.size === 0
  return (
    <div className="flex flex-col gap-1 pt-1.5">
      <span className="flex flex-wrap items-center gap-2">
        <span className="font-mono break-all">{row.slot}</span>
        {missing && <Tag tone="bad">{t('sources.missing')}</Tag>}
      </span>
      {row.profiles.length > 0 ? (
        <span className="text-xs text-muted">
          {row.profiles.map((name, i) => (
            <span key={name}>
              {i > 0 && ' · '}
              <span>{name}</span>
            </span>
          ))}
        </span>
      ) : (
        <span className="text-xs text-muted">{t('sources.noReference')}</span>
      )}
    </div>
  )
}

/** 언어 판이 없을 때 무엇이 대신 쓰이는지: 공통 → 기본 언어. */
function fallbackText(row: Row, locale: string, defaultLocale: string): string {
  if (locale === COMMON) return t('sources.none')
  if (row.byLocale.has(COMMON)) return t('sources.useCommon')
  if (locale !== defaultLocale && row.byLocale.has(defaultLocale)) return t('sources.useDefault', { locale: defaultLocale })
  return t('sources.none')
}

function Cell(props: { project: string; row: Row; locale: string; defaultLocale: string; selected: boolean; onSelect: () => void }) {
  const { project, row, locale, defaultLocale, selected, onSelect } = props
  const source = row.byLocale.get(locale)
  const label = `${row.slot} · ${localeLabel(locale, defaultLocale)}`
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={selected}
      onClick={onSelect}
      className={`box-border flex min-h-[120px] w-full cursor-pointer flex-col gap-2 rounded-lg border bg-bg p-2.5 text-left font-[inherit] text-fg ${
        selected ? 'border-accent' : source ? 'border-line' : 'border-dashed border-line'
      }`}
    >
      {source ? (
        <>
          <img src={blobUrl(project, source.hash)} alt="" loading="lazy" className="h-[80px] w-full rounded-md bg-panel object-contain" />
          <span className="font-mono text-xs text-muted">
            v{source.version} · {typeLabel(source.contentType)} · {formatTime(source.updatedAt)}
          </span>
        </>
      ) : (
        <span className="m-auto text-center text-xs text-muted">{fallbackText(row, locale, defaultLocale)}</span>
      )}
    </button>
  )
}

function SelectedPanel(props: {
  project: string
  selection: { slot: string; locale: string; row: Row } | null
  defaultLocale: string
  onChanged: () => void
  onDeleted: () => void
}) {
  const { project, selection, defaultLocale, onChanged, onDeleted } = props
  const [historyOpen, setHistoryOpen] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const historyId = useId()

  return (
    <aside aria-label={t('sources.selected')} className="card box-border flex min-w-0 flex-[1_1_300px] flex-col gap-3.5 p-5">
      <div>
        <div className="text-xs text-muted">{t('sources.selected')}</div>
        {selection && (
          <div className="mt-1 font-mono text-base break-all">
            {selection.slot} · {localeLabel(selection.locale, defaultLocale)}
          </div>
        )}
      </div>
      {!selection ? (
        <p className="m-0 text-muted">{t('sources.pick')}</p>
      ) : (
        <>
          <Preview project={project} source={selection.row.byLocale.get(selection.locale)} />
          <DropZone project={project} slot={selection.slot} locale={selection.locale} onUploaded={onChanged} />

          <button
            type="button"
            className="btn justify-between"
            aria-expanded={historyOpen}
            aria-controls={historyId}
            onClick={() => setHistoryOpen((o) => !o)}
          >
            {t('sources.history')}
            <span aria-hidden="true">{historyOpen ? '▴' : '▾'}</span>
          </button>
          <div id={historyId} hidden={!historyOpen}>
            {historyOpen && <History project={project} slot={selection.slot} defaultLocale={defaultLocale} />}
          </div>
          <p className="m-0 text-xs leading-relaxed text-muted">{t('sources.historyNote')}</p>

          {selection.row.byLocale.size > 0 && (
            <button type="button" className="btn btn-danger self-start" onClick={() => setConfirming(true)}>
              {t('sources.delete')}
            </button>
          )}
          {confirming && (
            <DeleteSlotDialog project={project} slot={selection.slot} onClose={() => setConfirming(false)} onDeleted={onDeleted} />
          )}
        </>
      )}
    </aside>
  )
}

function Preview({ project, source }: { project: string; source: SourceInfo | undefined }) {
  if (!source) return <p className="m-0 rounded-lg border border-dashed border-line p-4 text-center text-muted">{t('sources.noVersion')}</p>
  return (
    <img
      src={blobUrl(project, source.hash)}
      alt={`${source.slot} v${source.version}`}
      className="max-h-[220px] w-full rounded-lg border border-line bg-bg object-contain"
    />
  )
}

function useUpload(project: string, onUploaded: (result: UploadResult) => void) {
  return useMutation({
    mutationFn: ({ slot, locale, file }: { slot: string; locale: string; file: File }) =>
      // 형식은 서버가 바이트로 판정한다(요청의 Content-Type 은 보지 않는다).
      request<UploadResult>('PUT', `/projects/${seg(project)}/sources/${seg(slot)}?locale=${seg(locale)}`, { bytes: file }),
    onSuccess: onUploaded,
  })
}

function errorText(err: unknown): string {
  return err instanceof ApiRequestError ? err.message : t('error.network')
}

/** 고른 자리·언어에 파일 하나를 끌어다 놓거나 골라 올린다. */
function DropZone({ project, slot, locale, onUploaded }: { project: string; slot: string; locale: string; onUploaded: () => void }) {
  const [over, setOver] = useState(false)
  const upload = useUpload(project, onUploaded)

  function send(files: FileList | null | undefined) {
    const file = files?.[0]
    if (file) upload.mutate({ slot, locale, file })
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault()
    setOver(false)
    send(e.dataTransfer.files)
  }

  return (
    <div className="flex flex-col gap-2">
      <div
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        className={`rounded-[10px] border-2 border-dashed p-[18px] text-center leading-relaxed text-soft ${over ? 'border-accent' : 'border-line-strong'}`}
      >
        {t('sources.dropHere')}
        <br />
        {/* 입력은 감추고 라벨을 버튼처럼 보인다. 키보드 포커스는 입력에 가므로 링은 라벨이 대신 그린다. */}
        <label className="btn focus-ring-within mt-2">
          {t('sources.chooseFile')}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,image/svg+xml"
            className="sr-only"
            disabled={upload.isPending}
            onChange={(e) => {
              send(e.target.files)
              // 같은 파일을 다시 골라도 onChange 가 오게 비운다.
              e.target.value = ''
            }}
          />
        </label>
        <div className="mt-1.5 text-xs text-muted">{t('sources.formats')}</div>
      </div>
      <p aria-live="polite" className="m-0 text-[13px] text-muted">
        {upload.isPending && t('sources.uploading')}
        {upload.isSuccess && t(upload.data.created ? 'sources.uploaded' : 'sources.unchanged', { v: upload.data.version })}
      </p>
      {upload.isError && (
        <p role="alert" className="m-0 rounded-lg bg-danger-bg px-3 py-2 text-danger">
          {errorText(upload.error)}
        </p>
      )}
    </div>
  )
}

function versionFileName(slot: string, v: SourceVersionInfo): string {
  const locale = v.locale === '*' ? '' : `-${v.locale}`
  return `${slot}${locale}-v${v.version}.${typeLabel(v.contentType).toLowerCase()}`
}

function History({ project, slot, defaultLocale }: { project: string; slot: string; defaultLocale: string }) {
  const versions = useQuery({
    queryKey: queryKeys.sourceVersions(project, slot),
    queryFn: () => request<SourceVersionInfo[]>('GET', `/projects/${seg(project)}/sources/${seg(slot)}/versions`),
  })
  if (versions.isPending) return <p className="m-0 text-muted">{t('page.loading')}</p>
  if (versions.isError) {
    return (
      <p role="alert" className="m-0 text-danger">
        {versions.error.message}
      </p>
    )
  }
  if (versions.data.length === 0) return <p className="m-0 text-muted">{t('sources.noHistory')}</p>
  return (
    <ol aria-label={t('sources.history')} className="m-0 flex list-none flex-col gap-2 p-0 text-[13px]">
      {versions.data.map((v) => (
        <li key={`${v.locale}-${v.version}`} className="flex flex-wrap justify-between gap-x-3 gap-y-0.5">
          {/* 사용자가 올린 SVG 가 앱 출처의 문서로 열리지 않게 새 탭이 아니라 내려받기로 둔다. */}
          <a href={blobUrl(project, v.hash)} download={versionFileName(slot, v)} className="font-mono">
            v{v.version} · {localeLabel(v.locale, defaultLocale)} · {shortHash(v.hash)}
          </a>
          <span className="text-muted">
            {typeLabel(v.contentType)} · {formatSize(v.size)} · {formatTime(v.updatedAt)}
          </span>
        </li>
      ))}
    </ol>
  )
}

function DeleteSlotDialog({
  project,
  slot,
  onClose,
  onDeleted,
}: {
  project: string
  slot: string
  onClose: () => void
  onDeleted: () => void
}) {
  const remove = useMutation({
    mutationFn: () => request('DELETE', `/projects/${seg(project)}/sources/${seg(slot)}`),
    onSuccess: () => {
      onClose()
      onDeleted()
    },
  })
  return (
    <Dialog title={t('sources.delete')} onClose={onClose}>
      <p className="m-0 leading-relaxed text-soft">{t('sources.deleteBody', { slot })}</p>
      {remove.isError && (
        <p role="alert" className="m-0 rounded-lg bg-danger-bg px-3 py-2 text-danger">
          {errorText(remove.error)}
        </p>
      )}
      <div className="flex justify-end gap-2.5">
        <button type="button" className="btn" onClick={onClose}>
          {t('common.cancel')}
        </button>
        <button type="button" className="btn btn-danger" disabled={remove.isPending} onClick={() => remove.mutate()}>
          {remove.isPending ? t('sources.deleting') : t('sources.deleteConfirm')}
        </button>
      </div>
    </Dialog>
  )
}

/** 표에 없는 자리(설정이 아직 참조하지 않는 자리)에 처음 올린다. 이름은 SLOT_PATTERN 으로 먼저 거른다. */
function NewSlotDialog(props: {
  project: string
  locales: string[]
  defaultLocale: string
  onClose: () => void
  onUploaded: (slot: string, locale: string) => void
}) {
  const { project, locales, defaultLocale, onClose, onUploaded } = props
  const [slot, setSlot] = useState('')
  const [locale, setLocale] = useState(COMMON)
  const [file, setFile] = useState<File | null>(null)
  const [invalid, setInvalid] = useState<string | null>(null)
  const upload = useUpload(project, (r) => onUploaded(r.slot, r.locale))

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const name = slot.trim()
    if (!SLOT_PATTERN.test(name)) return setInvalid(t('sources.slotInvalid'))
    if (!file) return setInvalid(t('sources.fileMissing'))
    setInvalid(null)
    upload.mutate({ slot: name, locale, file })
  }

  const error = invalid ?? (upload.isError ? errorText(upload.error) : null)
  return (
    <Dialog title={t('sources.newSlot')} onClose={onClose}>
      <form className="flex flex-col gap-4" noValidate onSubmit={submit}>
        <label className="flex flex-col gap-1.5 text-[13px] text-soft">
          {t('sources.slotName')}
          <input
            value={slot}
            onChange={(e) => setSlot(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            placeholder="screen-home"
            className="field font-mono"
          />
        </label>
        <label className="flex flex-col gap-1.5 text-[13px] text-soft">
          {t('sources.locale')}
          <select value={locale} onChange={(e) => setLocale(e.target.value)} className="field">
            {locales.map((l) => (
              <option key={l} value={l}>
                {localeLabel(l, defaultLocale)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-[13px] text-soft">
          {t('sources.file')}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,image/svg+xml"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="text-fg"
          />
        </label>
        {error && (
          <p role="alert" className="m-0 rounded-lg bg-danger-bg px-3 py-2 text-danger">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2.5">
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={upload.isPending}>
            {upload.isPending ? t('sources.uploading') : t('sources.upload')}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
