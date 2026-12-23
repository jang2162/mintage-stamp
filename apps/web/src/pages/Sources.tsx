import {
  Accordion,
  AccordionItem,
  Alert,
  Button,
  Card,
  CardBody,
  ConfirmDialog,
  EmptyState,
  Field,
  FileUpload,
  Link,
  NativeSelect,
  TextInput,
} from '@develma/ui'
import {
  requiredSourceSlots,
  SLOT_PATTERN,
  templateFor,
  type ConfigResponse,
  type PresetInfo,
  type PresetRegistry,
  type ProjectConfig,
  type SourceInfo,
  type SourceVersionInfo,
  type TemplateDoc,
} from '@mintage/core/light'
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { useParams } from 'react-router'

import { apiUrl, ApiRequestError, request } from '../api.ts'
import { FieldError, LoadError, Loading } from '../components/feedback.tsx'
import { FormDialog } from '../components/FormDialog.tsx'
import { Panel } from '../components/Panel.tsx'
import { Tag } from '../components/Tag.tsx'
import { formatSize, formatTime, shortHash, typeLabel } from '../format.ts'
import { PageHeader, pageTitle } from '../layout/PageHeader.tsx'
import { queryKeys, seg, templatePath } from '../queries.ts'
import { presetRegistry } from '../registry.ts'
import { t } from '../strings.ts'

/** 공통 판(언어 없이 올린 원본)의 locale. 서버와 같은 값이다. */
const COMMON = '*'

type UploadResult = SourceInfo & { created: boolean }

type Row = { slot: string; profiles: string[]; byLocale: Map<string, SourceInfo> }

/** 설정의 조합(장)이 쓰는 템플릿 id(builtin/… 또는 project/…). 생성기가 읽는 자리를 알려면 이 문서들이 필요하다. */
function usedTemplateIds(config: ProjectConfig, presets: PresetRegistry): string[] {
  const ids = new Set<string>()
  for (const profile of Object.values(config.profiles)) {
    const preset = presets.get(profile.preset)
    if (!preset) continue
    for (const shot of profile.shots ?? [undefined]) {
      const id = templateFor(profile, shot, preset)
      if (id !== undefined) ids.add(id)
    }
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
  const registry = presetList.data ? presetRegistry(presetList.data) : null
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
      <PageHeader
        project={p}
        title={t('nav.sources')}
        actions={
          <Button disabled={!ready} onClick={() => setNewSlot(true)}>
            {t('sources.newSlot')}
          </Button>
        }
      >
        {cfg && <p className="m-0 text-ui-muted">{t('sources.intro', { locale: cfg.defaultLocale })}</p>}
      </PageHeader>

      {!ready && !error && <Loading />}
      {error && (
        <LoadError
          message={error.message}
          busy={config.isFetching || sources.isFetching || presetList.isFetching}
          onRetry={() => {
            for (const query of [config, sources, presetList]) if (query.isError) void query.refetch()
          }}
        />
      )}

      {ready && cfg && (
        <div className="flex flex-wrap items-start gap-5">
          <Card className="min-w-0 flex-[3_1_600px] max-sm:basis-full">
            <CardBody className="relative overflow-x-auto">
              {rows.length === 0 ? (
                <EmptyState title={t('sources.empty')} />
              ) : (
                // ui 의 Table 을 쓰지 않는다. 칸 하나하나가 고르는 단추인 격자라 줄을 읽는 표와 다르다.
                <table className="w-full min-w-[560px] border-separate border-spacing-3 text-left">
                  <caption className="sr-only">{t('sources.table')}</caption>
                  <thead>
                    <tr>
                      <th scope="col" className="w-[150px] text-sub font-normal text-ui-muted">
                        {t('sources.slot')}
                      </th>
                      {locales.map((l) => (
                        <th key={l} scope="col" className="text-sub font-normal text-ui-muted">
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
            </CardBody>
          </Card>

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
        <span className="font-mono wrap-anywhere">{row.slot}</span>
        {missing && <Tag tone="bad">{t('sources.missing')}</Tag>}
      </span>
      {row.profiles.length > 0 ? (
        <span className="text-sub text-ui-muted">
          {row.profiles.map((name, i) => (
            <span key={name}>
              {i > 0 && ' · '}
              <span>{name}</span>
            </span>
          ))}
        </span>
      ) : (
        <span className="text-sub text-ui-muted">{t('sources.noReference')}</span>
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
      className={`flex min-h-[120px] w-full cursor-pointer flex-col gap-2 rounded-ui border p-2.5 text-left hover:border-ui-accent-text ${
        selected
          ? 'border-ui-accent-text bg-ui-accent-soft'
          : source
            ? 'border-ui-control bg-ui-bg'
            : 'border-dashed border-ui-control bg-ui-bg'
      }`}
    >
      {source ? (
        <>
          <img
            src={blobUrl(project, source.hash)}
            alt=""
            loading="lazy"
            className="h-[80px] w-full rounded-ui-sm bg-ui-card object-contain"
          />
          <span className={`text-sub ${selected ? 'text-ui-fg' : 'text-ui-muted'}`}>
            v{source.version} · {typeLabel(source.contentType)} · {formatTime(source.updatedAt)}
          </span>
        </>
      ) : (
        <span className="m-auto text-center text-sub text-ui-muted">{fallbackText(row, locale, defaultLocale)}</span>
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
  const titleId = useId()

  return (
    <aside aria-labelledby={titleId} className="min-w-0 flex-[1_1_300px]">
      <Panel title={t('sources.selected')} titleId={titleId} bodyClassName="flex flex-col gap-4">
        {!selection ? (
          <p className="m-0 text-ui-muted">{t('sources.pick')}</p>
        ) : (
          <>
            <div className="font-mono wrap-anywhere">
              {selection.slot} · {localeLabel(selection.locale, defaultLocale)}
            </div>
            <Preview project={project} source={selection.row.byLocale.get(selection.locale)} />
            <Upload project={project} slot={selection.slot} locale={selection.locale} onUploaded={onChanged} />

            <Accordion onExpandedChange={(keys) => setHistoryOpen(keys.size > 0)}>
              <AccordionItem id="history" title={t('sources.history')}>
                {/* 펼친 뒤에 부른다. */}
                {historyOpen && <History project={project} slot={selection.slot} defaultLocale={defaultLocale} />}
              </AccordionItem>
            </Accordion>
            <p className="m-0 text-sub text-ui-muted">{t('sources.historyNote')}</p>

            {selection.row.byLocale.size > 0 && (
              <Button color="danger" className="self-start" onClick={() => setConfirming(true)}>
                {t('sources.delete')}
              </Button>
            )}
            {confirming && (
              <DeleteSlotDialog project={project} slot={selection.slot} onClose={() => setConfirming(false)} onDeleted={onDeleted} />
            )}
          </>
        )}
      </Panel>
    </aside>
  )
}

function Preview({ project, source }: { project: string; source: SourceInfo | undefined }) {
  if (!source)
    return <p className="m-0 rounded-ui border border-dashed border-ui-control p-4 text-center text-ui-muted">{t('sources.noVersion')}</p>
  return (
    <img
      src={blobUrl(project, source.hash)}
      alt={`${source.slot} v${source.version}`}
      className="max-h-[220px] w-full rounded-ui border border-ui-border bg-ui-bg object-contain"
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

/** 고른 자리·언어에 파일 하나를 끌어다 놓거나 골라 올린다. 형식은 거르지 않는다 — FileUpload 가 거른 파일은 아무 말 없이 사라져, 서버가 까닭을 말하게 둔다. */
function Upload({ project, slot, locale, onUploaded }: { project: string; slot: string; locale: string; onUploaded: () => void }) {
  const upload = useUpload(project, onUploaded)
  return (
    <div className="flex flex-col gap-2">
      <FileUpload
        // 고르자마자 올리므로 고른 파일의 목록은 두지 않는다.
        value={[]}
        label={t('sources.dropOrChoose')}
        description={t('sources.formats')}
        isDisabled={upload.isPending}
        onChange={([file]) => {
          if (file) upload.mutate({ slot, locale, file })
        }}
      />
      <p aria-live="polite" className="m-0 text-sub text-ui-muted">
        {upload.isPending && t('sources.uploading')}
        {upload.isSuccess && t(upload.data.created ? 'sources.uploaded' : 'sources.unchanged', { v: upload.data.version })}
      </p>
      {upload.isError && (
        <Alert color="danger" live="assertive">
          {errorText(upload.error)}
        </Alert>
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
  if (versions.isPending) return <Loading />
  if (versions.isError) {
    return <LoadError message={versions.error.message} busy={versions.isFetching} onRetry={() => void versions.refetch()} />
  }
  if (versions.data.length === 0) return <p className="m-0 text-ui-muted">{t('sources.noHistory')}</p>
  return (
    <ol aria-label={t('sources.history')} className="m-0 flex list-none flex-col gap-2 p-0 text-sub">
      {versions.data.map((v) => (
        <li key={`${v.locale}-${v.version}`} className="flex flex-wrap justify-between gap-x-3 gap-y-0.5">
          {/* 사용자가 올린 SVG 가 앱 출처의 문서로 열리지 않게 새 탭이 아니라 내려받기로 둔다. */}
          <Link href={blobUrl(project, v.hash)} download={versionFileName(slot, v)} underline="hover" className="font-mono">
            v{v.version} · {localeLabel(v.locale, defaultLocale)} · {shortHash(v.hash)}
          </Link>
          <span className="text-ui-muted">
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
  return (
    <ConfirmDialog
      isOpen
      tone="danger"
      fallbackFocusRef={pageTitle}
      title={t('sources.delete')}
      description={t('sources.deleteBody', { slot })}
      confirmLabel={t('sources.deleteConfirm')}
      onConfirm={async () => {
        await request('DELETE', `/projects/${seg(project)}/sources/${seg(slot)}`)
        onDeleted()
      }}
      errorMessage={errorText}
      onOpenChange={onClose}
    />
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
  const fileId = useId()
  const [invalid, setInvalid] = useState<'slot' | 'file' | null>(null)
  const upload = useUpload(project, (r) => onUploaded(r.slot, r.locale))

  function submit() {
    const name = slot.trim()
    if (!SLOT_PATTERN.test(name)) return setInvalid('slot')
    if (!file) return setInvalid('file')
    setInvalid(null)
    upload.mutate({ slot: name, locale, file })
  }

  return (
    <FormDialog
      title={t('sources.newSlot')}
      submitLabel={t('sources.upload')}
      busy={upload.isPending}
      error={upload.isError && errorText(upload.error)}
      onSubmit={submit}
      onClose={onClose}
    >
      <Field
        label={t('sources.slotName')}
        isInvalid={invalid === 'slot'}
        errorMessage={invalid === 'slot' && <FieldError>{t('sources.slotInvalid')}</FieldError>}
      >
        <TextInput
          autoFocus
          value={slot}
          onChange={(e) => setSlot(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          placeholder="screen-home"
          className="w-full"
        />
      </Field>
      <Field label={t('sources.locale')}>
        <NativeSelect value={locale} onChange={(e) => setLocale(e.target.value)} className="w-full">
          {locales.map((l) => (
            <option key={l} value={l}>
              {localeLabel(l, defaultLocale)}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <div role="group" aria-labelledby={fileId} className="flex flex-col gap-1.5">
        <span id={fileId} className="font-medium">
          {t('sources.file')}
        </span>
        <FileUpload
          value={file ? [file] : []}
          label={t('sources.dropOrChoose')}
          description={t('sources.formats')}
          onChange={([next]) => setFile(next ?? null)}
        />
        {invalid === 'file' && (
          <span className="text-sub text-ui-danger-text">
            <FieldError>{t('sources.fileMissing')}</FieldError>
          </span>
        )}
      </div>
    </FormDialog>
  )
}
