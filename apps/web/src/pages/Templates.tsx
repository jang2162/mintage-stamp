import {
  SLOT_PATTERN,
  type ConfigIssue,
  type OutputInfo,
  type PresetInfo,
  type TemplateDoc,
  type TemplateInfo,
  type TemplateSaveResponse,
  type TemplateUser,
} from '@mintage/core/light'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'

import { ApiRequestError, request } from '../api.ts'
import { Dialog } from '../components/Dialog.tsx'
import { copyName, formatTime } from '../format.ts'
import { editorPath, queryKeys, seg, templatePath, usageText } from '../queries.ts'
import { t } from '../strings.ts'
import { outputFileUrl, previewFile, useOutputs } from './Outputs.tsx'

/** 템플릿 미리보기: 그 템플릿을 쓰는 프로필·장의 산출물 중 파일이 있는 첫 것. */
function templatePreview(
  template: TemplateInfo,
  outputs: OutputInfo[],
): { output: OutputInfo; file: OutputInfo['files'][number] } | undefined {
  for (const { profile, shots } of template.usedBy) {
    for (const output of outputs) {
      if (output.key.profile !== profile) continue
      // 장마다 템플릿이 다를 수 있어 그 템플릿을 쓰는 장의 산출물만 본다.
      if (shots && (output.key.shot === null || !shots.includes(output.key.shot))) continue
      const file = previewFile(output)
      if (file) return { output, file }
    }
  }
  return undefined
}

const templateId = (x: TemplateInfo) => `${x.builtin ? 'builtin' : 'project'}/${x.name}`

/** 쓰는 곳의 첫 조합(장이 있으면 첫 장). 편집기는 이 조합으로 연다. */
function firstCombo(users: TemplateUser[]): { profile: string; shot?: string | null } | undefined {
  const [first] = users
  return first && { profile: first.profile, shot: first.shots?.[0] ?? null }
}

type Action = { kind: 'duplicate' | 'delete'; template: TemplateInfo }

/** 템플릿: 내장·프로젝트 목록, 크기, 쓰는 곳(장 단위), 미리보기, 새로 만들기·복제·삭제, 편집기로 열기, JSON 파일 올리기. */
export function Templates() {
  const p = useParams().p!
  const templates = useQuery({
    queryKey: queryKeys.templates(p),
    queryFn: () => request<TemplateInfo[]>('GET', `/projects/${seg(p)}/templates`),
  })
  const [action, setAction] = useState<Action | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  // 미리보기 이미지만 고르므로 생성 중이어도 다시 부르지 않는다.
  const outputs = useOutputs(p)
  const projectId = useId()
  const builtinId = useId()
  const list = templates.data
  const own = list?.filter((x) => !x.builtin) ?? []
  const builtin = list?.filter((x) => x.builtin) ?? []

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <div className="text-[13px] text-muted">
            <Link to="/">{t('overview.breadcrumb')}</Link> /{' '}
            <Link to={`/p/${seg(p)}`} className="font-mono">
              {p}
            </Link>
          </div>
          <h1 className="m-0 text-[26px] font-semibold">{t('nav.templates')}</h1>
          <p className="m-0 text-muted">{t('templates.intro')}</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
          {t('templates.new')}
        </button>
      </header>

      {templates.isPending && <p className="m-0 text-muted">{t('page.loading')}</p>}
      {templates.isError && (
        <p role="alert" className="m-0 text-danger">
          {templates.error.message}
        </p>
      )}

      {list && (
        <>
          <section aria-labelledby={projectId} className="flex flex-col gap-3">
            <h2 id={projectId} className="m-0 text-base">
              {t('templates.project')}
            </h2>
            {own.length === 0 ? (
              <p className="m-0 text-muted">{t('templates.noProject')}</p>
            ) : (
              <TemplateGrid project={p} templates={own} outputs={outputs.data ?? []} onAction={setAction} />
            )}
          </section>
          <section aria-labelledby={builtinId} className="flex flex-col gap-3">
            <h2 id={builtinId} className="m-0 flex items-center gap-2 text-base">
              {t('templates.builtin')} <span className="tag tag-none">{t('templates.readOnly')}</span>
            </h2>
            <TemplateGrid project={p} templates={builtin} outputs={outputs.data ?? []} onAction={setAction} />
          </section>
        </>
      )}

      {notice && (
        <p role="status" className="m-0 rounded-lg bg-ok-bg px-3 py-2 text-ok">
          {notice}
        </p>
      )}

      {creating && <NewTemplateDialog project={p} onClose={() => setCreating(false)} />}
      <UploadForm project={p} templates={own} />

      {action?.kind === 'duplicate' && (
        <DuplicateDialog
          project={p}
          template={action.template}
          taken={own.map((x) => x.name)}
          onClose={() => setAction(null)}
          onDone={(name) => {
            setAction(null)
            setNotice(t('templates.duplicated', { id: templateId(action.template), name }))
          }}
        />
      )}
      {action?.kind === 'delete' && <DeleteDialog project={p} template={action.template} onClose={() => setAction(null)} />}
    </>
  )
}

function TemplateGrid(props: { project: string; templates: TemplateInfo[]; outputs: OutputInfo[]; onAction: (a: Action) => void }) {
  const { project, templates, outputs, onAction } = props
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3.5 xl:grid-cols-4">
      {templates.map((x) => (
        <TemplateCard key={x.name} project={project} template={x} preview={templatePreview(x, outputs)} onAction={onAction} />
      ))}
    </div>
  )
}

function sizeText([w, h]: [number, number]): string {
  return w > 0 && h > 0 ? t('templates.size', { w, h }) : t('templates.sizeUnknown')
}

function TemplateCard({
  project,
  template,
  preview,
  onAction,
}: {
  project: string
  template: TemplateInfo
  preview: ReturnType<typeof templatePreview>
  onAction: (a: Action) => void
}) {
  const id = templateId(template)
  const [w, h] = template.size
  return (
    <article className="card flex min-w-0 flex-col gap-2.5 p-3.5">
      {preview ? (
        <div className="flex aspect-[4/3] items-center justify-center overflow-hidden rounded-lg border border-line bg-bg">
          <img src={outputFileUrl(project, preview.output, preview.file)} alt={id} className="h-full w-full object-contain" />
        </div>
      ) : (
        // 쓰는 산출물이 없으면 캔버스 비율만 그린다.
        <div className="flex aspect-[4/3] items-center justify-center rounded-lg border border-line bg-bg p-3">
          <div
            role="img"
            aria-label={t('templates.placeholder', { size: sizeText(template.size) })}
            className="flex max-h-full max-w-full items-center justify-center rounded border border-dashed border-line-strong text-xs text-muted"
            style={
              w > 0 && h > 0 ? { aspectRatio: `${w} / ${h}`, width: w >= h ? '100%' : 'auto', height: w >= h ? 'auto' : '100%' } : undefined
            }
          >
            <span aria-hidden="true" className="p-1">
              {sizeText(template.size)}
            </span>
          </div>
        </div>
      )}
      <span className="font-mono text-[13px] break-all">{id}</span>
      <span className="text-[13px] text-muted">{sizeText(template.size)}</span>
      <span className="text-[13px] text-muted">
        {template.usedBy.length > 0 ? t('templates.usedBy', { users: usageText(template.usedBy) }) : t('templates.unused')}
      </span>
      {template.updatedAt && <span className="text-xs text-muted">{formatTime(template.updatedAt)}</span>}
      <div className="mt-auto flex flex-wrap gap-2 pt-1">
        <Link
          to={editorPath(project, id, firstCombo(template.usedBy))}
          // 내장 템플릿은 편집기가 먼저 복제를 묻는다(시안의 「복제해서 편집」).
          aria-label={t(template.builtin ? 'templates.duplicateEditLabel' : 'templates.editLabel', { id })}
          className="btn min-h-[36px] px-3"
        >
          {t(template.builtin ? 'templates.duplicateEdit' : 'templates.edit')}
        </Link>
        <button
          type="button"
          className="btn min-h-[36px] px-3"
          aria-label={t('templates.duplicateLabel', { id })}
          onClick={() => onAction({ kind: 'duplicate', template })}
        >
          {t('templates.duplicate')}
        </button>
        {!template.builtin && (
          <button
            type="button"
            className="btn btn-danger min-h-[36px] px-3"
            aria-label={t('templates.deleteLabel', { id })}
            onClick={() => onAction({ kind: 'delete', template })}
          >
            {t('templates.delete')}
          </button>
        )}
      </div>
    </article>
  )
}

function errorText(err: unknown): string {
  return err instanceof ApiRequestError ? err.message : t('error.network')
}

/** 새 이름으로 만들기(If-None-Match: *). 이미 있는 이름(412)은 이름 칸의 문제로 알린다. */
async function createTemplate(project: string, name: string, doc: TemplateDoc): Promise<TemplateSaveResponse> {
  return request<TemplateSaveResponse>('PUT', `/projects/${seg(project)}/templates/${seg(name)}`, {
    body: doc,
    headers: { 'If-None-Match': '*' },
  })
}

function createErrorText(err: unknown): string {
  return err instanceof ApiRequestError && err.status === 412 ? t('templates.nameTaken') : errorText(err)
}

/** 이름 칸 하나와 확인·취소 버튼. 복제 대화상자가 쓴다. */
function NameDialog(props: {
  title: string
  hint: string
  submit: string
  pending: boolean
  problem: string | null
  initial: string
  onSubmit: (name: string) => void
  onClose: () => void
}) {
  const { title, hint, submit, pending, problem, initial, onSubmit, onClose } = props
  const id = useId()
  const [name, setName] = useState(initial)
  const [invalid, setInvalid] = useState(false)
  const shown = invalid ? t('templates.nameInvalid') : problem
  return (
    <Dialog title={title} onClose={onClose}>
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          const ok = SLOT_PATTERN.test(name)
          setInvalid(!ok)
          if (ok) onSubmit(name)
        }}
      >
        <p className="m-0 text-[13px] leading-relaxed text-muted">{hint}</p>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={id} className="text-[13px] text-soft">
            {t('templates.name')}
          </label>
          <input id={id} className="field font-mono" value={name} onChange={(e) => setName(e.target.value)} aria-invalid={shown !== null} />
          {shown && (
            <p role="alert" className="m-0 text-[13px] text-danger">
              {shown}
            </p>
          )}
        </div>
        <div className="flex justify-end gap-2.5">
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={pending}>
            {pending ? t('templates.duplicating') : submit}
          </button>
        </div>
      </form>
    </Dialog>
  )
}

/** 내장·프로젝트 템플릿을 새 이름으로 이 프로젝트에 넣는다. 문서는 지금 판을 읽어 그대로 보낸다. */
function DuplicateDialog(props: {
  project: string
  template: TemplateInfo
  taken: string[]
  onClose: () => void
  onDone: (name: string) => void
}) {
  const { project, template, taken, onClose, onDone } = props
  const queryClient = useQueryClient()
  const id = templateId(template)
  const duplicate = useMutation({
    mutationFn: async (name: string) => {
      const doc = await request<TemplateDoc>('GET', templatePath(project, id))
      await createTemplate(project, name, doc)
      return name
    },
    onSuccess: (name) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.templates(project) })
      onDone(name)
    },
  })
  return (
    <NameDialog
      title={t('templates.duplicateTitle', { id })}
      hint={t('templates.duplicateHint')}
      submit={t('templates.duplicate')}
      pending={duplicate.isPending}
      problem={duplicate.isError ? createErrorText(duplicate.error) : null}
      initial={copyName(template.name, taken)}
      onSubmit={(name) => duplicate.mutate(name)}
      onClose={onClose}
    />
  )
}

/** 프로젝트 템플릿을 목록의 판으로 지운다. 쓰는 곳이 있으면 서버가 409 와 함께 알린 쓰는 곳을 보인다. */
function DeleteDialog({ project, template, onClose }: { project: string; template: TemplateInfo; onClose: () => void }) {
  const queryClient = useQueryClient()
  const id = templateId(template)
  const remove = useMutation({
    mutationFn: () =>
      request('DELETE', `/projects/${seg(project)}/templates/${seg(template.name)}`, { headers: { 'If-Match': `"v${template.version}"` } }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.project(project) })
      onClose()
    },
  })
  const err = remove.error
  const inUse =
    err instanceof ApiRequestError && err.status === 409 && Array.isArray(err.body.usedBy) ? (err.body.usedBy as TemplateUser[]) : null
  return (
    <Dialog title={t('templates.deleteTitle', { id })} onClose={onClose}>
      <p className="m-0 text-[13px] leading-relaxed text-muted">{t('templates.deleteBody')}</p>
      {inUse ? (
        <div role="alert" className="flex flex-col gap-1 rounded-lg bg-danger-bg px-3 py-2 text-[13px] text-danger">
          <span>{t('templates.inUse')}</span>
          <span className="sr-only">{t('templates.inUseList')}</span>
          <ul className="m-0 flex list-none flex-col gap-0.5 p-0 font-mono">
            {inUse.map((u) => (
              <li key={u.profile}>{usageText([u])}</li>
            ))}
          </ul>
        </div>
      ) : (
        err && (
          <p role="alert" className="m-0 rounded-lg bg-danger-bg px-3 py-2 text-[13px] text-danger">
            {errorText(err)}
          </p>
        )
      )}
      <div className="flex justify-end gap-2.5">
        <button type="button" className="btn" onClick={onClose}>
          {t('common.cancel')}
        </button>
        <button type="button" className="btn btn-danger" disabled={remove.isPending || inUse !== null} onClick={() => remove.mutate()}>
          {remove.isPending ? t('templates.deleting') : t('templates.delete')}
        </button>
      </div>
    </Dialog>
  )
}

/** 템플릿 종류 프리셋의 출력·기기 크기. 같은 크기는 처음 것만. */
function presetSizes(presets: PresetInfo[]): { label: string; size: [number, number] }[] {
  const seen = new Set<string>()
  const sizes: { label: string; size: [number, number] }[] = []
  for (const preset of presets) {
    if (preset.kind !== 'template') continue
    const items = preset.devices
      ? Object.values(preset.devices).map((d) => ({ title: d.title, w: d.width, h: d.height }))
      : preset.outputs.map((o) => ({ title: o.name, w: o.width, h: o.height }))
    for (const { title, w, h } of items) {
      const key = `${w}x${h}`
      if (seen.has(key)) continue
      seen.add(key)
      sizes.push({ label: `${preset.title} · ${title} · ${w}×${h}`, size: [w, h] })
    }
  }
  return sizes
}

/** 고른 프리셋 크기의 빈 템플릿을 만들고 편집기로 연다. */
function NewTemplateDialog({ project, onClose }: { project: string; onClose: () => void }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const nameId = useId()
  const sizeId = useId()
  const presets = useQuery({ queryKey: queryKeys.presets, queryFn: () => request<PresetInfo[]>('GET', '/presets') })
  const sizes = presets.data ? presetSizes(presets.data) : []
  const [name, setName] = useState('')
  const [sizeIndex, setSizeIndex] = useState(0)
  const [invalid, setInvalid] = useState(false)
  const create = useMutation({
    mutationFn: (v: { name: string; size: [number, number] }) => createTemplate(project, v.name, { size: v.size, layers: [] }),
    onSuccess: (_, v) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.templates(project) })
      void navigate(editorPath(project, `project/${v.name}`))
    },
  })

  function submit(e: FormEvent) {
    e.preventDefault()
    const size = sizes[sizeIndex]?.size
    const ok = SLOT_PATTERN.test(name)
    setInvalid(!ok)
    if (ok && size) create.mutate({ name, size })
  }

  return (
    <Dialog title={t('templates.new')} onClose={onClose}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <p className="m-0 text-[13px] text-muted">{t('templates.newHint')}</p>
        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor={nameId} className="text-[13px] text-soft">
            {t('templates.name')}
          </label>
          <input id={nameId} className="field font-mono" value={name} onChange={(e) => setName(e.target.value)} aria-invalid={invalid} />
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor={sizeId} className="text-[13px] text-soft">
            {t('templates.newSize')}
          </label>
          <select id={sizeId} className="field" value={sizeIndex} onChange={(e) => setSizeIndex(Number(e.target.value))}>
            {sizes.map((s, i) => (
              <option key={s.label} value={i}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
        {invalid && <p className="m-0 text-[13px] text-danger">{t('templates.nameInvalid')}</p>}
        {create.isError && (
          <p role="alert" className="m-0 rounded-lg bg-danger-bg px-3 py-2 text-danger">
            {createErrorText(create.error)}
          </p>
        )}
        <div className="flex justify-end gap-2.5">
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={create.isPending || sizes.length === 0}>
            {create.isPending ? t('templates.creating') : t('templates.create')}
          </button>
        </div>
      </form>
    </Dialog>
  )
}

/**
 * JSON 파일을 project/<이름> 으로 올린다. 검증은 서버가 하고 422 면 이슈를 그대로 보인다.
 * 목록에 있는 이름이면 목록의 판으로 덮고(If-Match), 없으면 새로 만든다(If-None-Match). 그사이 바뀌었으면 412 를 그대로 보인다.
 */
function UploadForm({ project, templates }: { project: string; templates: TemplateInfo[] }) {
  const queryClient = useQueryClient()
  const formId = useId()
  const nameId = useId()
  const nameErrorId = useId()
  const [name, setName] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [problem, setProblem] = useState<'name' | 'file' | null>(null)
  const upload = useMutation({
    mutationFn: async (v: { name: string; file: File; version: number | null }) => {
      const precondition: Record<string, string> = v.version === null ? { 'If-None-Match': '*' } : { 'If-Match': `"v${v.version}"` }
      // 검증은 서버가 한다. 바이트를 그대로 보내야 422 이슈의 경로가 올린 파일과 맞는다.
      const saved = await request<TemplateSaveResponse>('PUT', `/projects/${seg(project)}/templates/${seg(v.name)}`, {
        bytes: v.file,
        headers: { 'Content-Type': 'application/json', ...precondition },
      })
      return { name: v.name, version: saved.version, unchanged: saved.version === v.version }
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.project(project) }),
  })
  const issues: ConfigIssue[] =
    upload.error instanceof ApiRequestError && upload.error.status === 422 ? (upload.error.body.error.issues ?? []) : []

  function pick(next: File | undefined) {
    setFile(next ?? null)
    if (!next) return
    // 이름을 아직 안 적었으면 파일 이름에서 채운다.
    const stem = next.name.replace(/\.json$/i, '')
    if (name === '' && SLOT_PATTERN.test(stem)) setName(stem)
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!SLOT_PATTERN.test(name)) return setProblem('name')
    if (!file) return setProblem('file')
    setProblem(null)
    upload.mutate({ name, file, version: templates.find((x) => x.name === name)?.version ?? null })
  }

  return (
    <form aria-labelledby={formId} onSubmit={submit} noValidate className="card flex flex-col gap-3 p-5">
      <h2 id={formId} className="m-0 text-base">
        {t('templates.upload')}
      </h2>
      <p className="m-0 text-[13px] text-muted">{t('templates.uploadHint')}</p>
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex min-w-0 flex-[1_1_220px] flex-col gap-1.5">
          <label htmlFor={nameId} className="text-[13px] text-soft">
            {t('templates.name')}
          </label>
          <input
            id={nameId}
            className="field font-mono"
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-invalid={problem === 'name'}
            aria-describedby={problem === 'name' ? nameErrorId : undefined}
          />
        </div>
        <label className="btn focus-ring-within">
          {t('templates.file')}
          <input
            type="file"
            accept="application/json,.json"
            className="sr-only"
            onChange={(e) => {
              pick(e.target.files?.[0])
              e.target.value = ''
            }}
          />
        </label>
        <button type="submit" className="btn btn-primary" disabled={upload.isPending}>
          {t('templates.submit')}
        </button>
      </div>
      {file && <span className="font-mono text-[13px] text-muted">{file.name}</span>}
      {problem === 'name' && (
        <p id={nameErrorId} className="m-0 text-[13px] text-danger">
          {t('templates.nameInvalid')}
        </p>
      )}
      {problem === 'file' && <p className="m-0 text-[13px] text-danger">{t('templates.fileMissing')}</p>}
      <p aria-live="polite" className="m-0 text-[13px] text-muted">
        {upload.isPending && t('templates.uploading')}
        {upload.isSuccess &&
          t(upload.data.unchanged ? 'templates.unchanged' : 'templates.uploaded', { name: upload.data.name, version: upload.data.version })}
      </p>
      {upload.isError &&
        (issues.length > 0 ? (
          <div role="alert" className="flex flex-col gap-1 rounded-lg bg-danger-bg px-3 py-2 text-danger">
            <span className="font-medium">{t('templates.issues')}</span>
            <ul className="m-0 flex list-none flex-col gap-0.5 p-0 text-[13px]">
              {issues.map((i, n) => (
                <li key={n}>
                  <span className="font-mono">{i.path || '/'}</span> — {i.message}
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p role="alert" className="m-0 rounded-lg bg-danger-bg px-3 py-2 text-danger">
            {errorText(upload.error)}
          </p>
        ))}
    </form>
  )
}
