import { Alert, Button, Card, CardBody, CardHeader, ConfirmDialog, Field, Grid, Heading, NativeSelect, TextInput } from '@develma/ui'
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
import { useNavigate, useParams } from 'react-router'

import { ApiRequestError, request, requestList } from '../api.ts'
import { FieldError, IssueList, LoadError, Loading } from '../components/feedback.tsx'
import { FileButton } from '../components/FileButton.tsx'
import { FormDialog } from '../components/FormDialog.tsx'
import { Tag } from '../components/Tag.tsx'
import { copyName, formatTime } from '../format.ts'
import { PageHeader, pageTitle } from '../layout/PageHeader.tsx'
import { editorPath, queryKeys, seg, templatePath, usageText } from '../queries.ts'
import { t } from '../strings.ts'
import { outputFileUrl, Preview, previewFile, useOutputs } from './Outputs.tsx'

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
    queryFn: () => requestList<TemplateInfo>(`/projects/${seg(p)}/templates`),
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
      <PageHeader project={p} title={t('nav.templates')} actions={<Button onClick={() => setCreating(true)}>{t('templates.new')}</Button>}>
        <p className="m-0 text-ui-muted">{t('templates.intro')}</p>
      </PageHeader>

      {notice && (
        <Alert color="success" live="polite">
          {notice}
        </Alert>
      )}
      {templates.isPending && <Loading />}
      {templates.isError && (
        <LoadError message={templates.error.message} busy={templates.isFetching} onRetry={() => void templates.refetch()} />
      )}

      {list && (
        <>
          <section aria-labelledby={projectId} className="flex flex-col gap-3">
            <Heading level={2} size="title" id={projectId}>
              {t('templates.project')}
            </Heading>
            {own.length === 0 ? (
              <p className="m-0 text-ui-muted">{t('templates.noProject')}</p>
            ) : (
              <TemplateGrid project={p} templates={own} outputs={outputs.data ?? []} onAction={setAction} />
            )}
          </section>
          <section aria-labelledby={builtinId} className="flex flex-col gap-3">
            <Heading level={2} size="title" id={builtinId} className="flex items-center gap-2">
              {t('templates.builtin')} <Tag tone="none">{t('templates.readOnly')}</Tag>
            </Heading>
            <TemplateGrid project={p} templates={builtin} outputs={outputs.data ?? []} onAction={setAction} />
          </section>
        </>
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
    <Grid minColWidth="md">
      {templates.map((x) => (
        <TemplateCard key={x.name} project={project} template={x} preview={templatePreview(x, outputs)} onAction={onAction} />
      ))}
    </Grid>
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
    <article className="min-w-0">
      <Card className="h-full">
        <CardBody className="flex flex-col gap-2">
          <Preview>
            {preview ? (
              <img src={outputFileUrl(project, preview.output, preview.file)} alt={id} className="h-full w-full object-contain" />
            ) : (
              // 쓰는 산출물이 없으면 캔버스 비율만 그린다.
              <div className="flex h-full w-full items-center justify-center p-3">
                <div
                  role="img"
                  aria-label={t('templates.placeholder', { size: sizeText(template.size) })}
                  className="flex max-h-full max-w-full items-center justify-center rounded-ui-sm border border-dashed border-ui-control"
                  style={
                    w > 0 && h > 0
                      ? { aspectRatio: `${w} / ${h}`, width: w >= h ? '100%' : 'auto', height: w >= h ? 'auto' : '100%' }
                      : undefined
                  }
                >
                  <span aria-hidden="true" className="p-1 whitespace-nowrap">
                    {sizeText(template.size)}
                  </span>
                </div>
              </div>
            )}
          </Preview>
          <span className="font-mono wrap-anywhere">{id}</span>
          <span className="text-sub text-ui-muted">{sizeText(template.size)}</span>
          <span className="text-sub text-ui-muted">
            {template.usedBy.length > 0 ? t('templates.usedBy', { users: usageText(template.usedBy) }) : t('templates.unused')}
          </span>
          {template.updatedAt && <span className="text-sub text-ui-muted">{formatTime(template.updatedAt)}</span>}
          <div className="mt-auto flex flex-wrap gap-2 pt-1">
            <Button
              size="sm"
              color="neutral"
              href={editorPath(project, id, firstCombo(template.usedBy))}
              // 내장 템플릿은 편집기가 먼저 복제를 묻는다(시안의 「복제해서 편집」).
              aria-label={t(template.builtin ? 'templates.duplicateEditLabel' : 'templates.editLabel', { id })}
            >
              {t(template.builtin ? 'templates.duplicateEdit' : 'templates.edit')}
            </Button>
            <Button
              size="sm"
              color="neutral"
              aria-label={t('templates.duplicateLabel', { id })}
              onClick={() => onAction({ kind: 'duplicate', template })}
            >
              {t('templates.duplicate')}
            </Button>
            {!template.builtin && (
              <Button
                size="sm"
                color="danger"
                aria-label={t('templates.deleteLabel', { id })}
                onClick={() => onAction({ kind: 'delete', template })}
              >
                {t('templates.delete')}
              </Button>
            )}
          </div>
        </CardBody>
      </Card>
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

/** 만들기 실패를 이름 칸의 문제(이미 있는 이름)와 그 밖의 오류로 가른다. */
function createProblems(err: unknown): { ofName: string | null; other: string | null } {
  if (!err) return { ofName: null, other: null }
  if (err instanceof ApiRequestError && err.status === 412) return { ofName: t('templates.nameTaken'), other: null }
  return { ofName: null, other: errorText(err) }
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
  const [name, setName] = useState(() => copyName(template.name, taken))
  const [invalid, setInvalid] = useState(false)
  const problems = createProblems(duplicate.error)
  const problem = invalid ? t('templates.nameInvalid') : problems.ofName
  return (
    <FormDialog
      title={t('templates.duplicateTitle', { id })}
      submitLabel={t('templates.duplicate')}
      busy={duplicate.isPending}
      error={problems.other}
      onSubmit={() => {
        const ok = SLOT_PATTERN.test(name)
        setInvalid(!ok)
        if (ok) duplicate.mutate(name)
      }}
      onClose={onClose}
    >
      <NameField hint={t('templates.duplicateHint')} name={name} problem={problem} onChange={setName} />
    </FormDialog>
  )
}

/** 만들기·복제 대화상자의 이름 칸. */
function NameField(props: { hint: string; name: string; problem: string | null; onChange: (name: string) => void }) {
  const { hint, name, problem, onChange } = props
  return (
    <Field
      label={t('templates.name')}
      description={hint}
      isInvalid={problem !== null}
      errorMessage={problem && <FieldError>{problem}</FieldError>}
    >
      <TextInput
        autoFocus
        autoComplete="off"
        spellCheck={false}
        value={name}
        onChange={(e) => onChange(e.target.value)}
        className="w-full"
      />
    </Field>
  )
}

/** 프로젝트 템플릿을 목록의 판으로 지운다. 쓰는 곳이 있으면 서버가 409 와 함께 알린 쓰는 곳을 보인다. */
function DeleteDialog({ project, template, onClose }: { project: string; template: TemplateInfo; onClose: () => void }) {
  const queryClient = useQueryClient()
  const id = templateId(template)
  const [inUse, setInUse] = useState(false)

  async function remove() {
    try {
      await request('DELETE', `/projects/${seg(project)}/templates/${seg(template.name)}`, {
        headers: { 'If-Match': `"v${template.version}"` },
      })
    } catch (err) {
      setInUse(usersOf(err) !== null)
      throw err
    }
    // 목록에서 사라진 뒤에 닫아야 창이 초점 둘 곳을 바로 안다.
    await queryClient.invalidateQueries({ queryKey: queryKeys.project(project) })
  }

  return (
    <ConfirmDialog
      isOpen
      tone="danger"
      fallbackFocusRef={pageTitle}
      title={t('templates.deleteTitle', { id })}
      description={t('templates.deleteBody')}
      confirmLabel={t('templates.delete')}
      isConfirmDisabled={inUse}
      onConfirm={remove}
      errorMessage={(err) => {
        const users = usersOf(err)
        if (!users) return errorText(err)
        return (
          <>
            {t('templates.inUse')}
            <ul aria-label={t('templates.inUseList')} className="mt-1 mb-0 flex list-none flex-col gap-0.5 p-0 font-mono">
              {users.map((u) => (
                <li key={u.profile}>{usageText([u])}</li>
              ))}
            </ul>
          </>
        )
      }}
      onOpenChange={onClose}
    />
  )
}

/** 쓰는 곳이 있어 못 지운 409 면 그 쓰는 곳. */
function usersOf(err: unknown): TemplateUser[] | null {
  return err instanceof ApiRequestError && err.status === 409 && Array.isArray(err.body.usedBy) ? (err.body.usedBy as TemplateUser[]) : null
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
  const presets = useQuery({ queryKey: queryKeys.presets, queryFn: () => requestList<PresetInfo>('/presets') })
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

  function submit() {
    const size = sizes[sizeIndex]?.size
    const ok = SLOT_PATTERN.test(name)
    setInvalid(!ok)
    if (ok && size) create.mutate({ name, size })
  }

  const problems = createProblems(create.error)
  const problem = invalid ? t('templates.nameInvalid') : problems.ofName
  return (
    <FormDialog
      title={t('templates.new')}
      submitLabel={t('templates.create')}
      busy={create.isPending}
      error={problems.other}
      disabled={sizes.length === 0}
      onSubmit={submit}
      onClose={onClose}
    >
      <NameField hint={t('templates.newHint')} name={name} problem={problem} onChange={setName} />
      <Field label={t('templates.newSize')}>
        <NativeSelect value={sizeIndex} onChange={(e) => setSizeIndex(Number(e.target.value))} className="w-full">
          {sizes.map((s, i) => (
            <option key={s.label} value={i}>
              {s.label}
            </option>
          ))}
        </NativeSelect>
      </Field>
    </FormDialog>
  )
}

/**
 * JSON 파일을 project/<이름> 으로 올린다. 검증은 서버가 하고 422 면 이슈를 그대로 보인다.
 * 목록에 있는 이름이면 목록의 판으로 덮고(If-Match), 없으면 새로 만든다(If-None-Match). 그사이 바뀌었으면 412 를 그대로 보인다.
 */
function UploadForm({ project, templates }: { project: string; templates: TemplateInfo[] }) {
  const queryClient = useQueryClient()
  const formId = useId()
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

  function pick(next: File) {
    setFile(next)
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
    <form aria-labelledby={formId} onSubmit={submit} noValidate>
      <Card>
        <CardHeader>
          <Heading level={2} size="title" id={formId}>
            {t('templates.upload')}
          </Heading>
        </CardHeader>
        <CardBody className="flex flex-col gap-4">
          <p className="m-0 text-ui-muted">{t('templates.uploadHint')}</p>
          <Field
            label={t('templates.name')}
            isInvalid={problem === 'name'}
            errorMessage={problem === 'name' && <FieldError>{t('templates.nameInvalid')}</FieldError>}
          >
            <TextInput autoComplete="off" spellCheck={false} value={name} onChange={(e) => setName(e.target.value)} className="w-full" />
          </Field>
          <div className="flex flex-wrap items-center gap-2">
            <FileButton label={t('templates.file')} accept={['application/json', '.json']} onFile={pick} />
            {file && <span className="min-w-0 font-mono text-sub wrap-anywhere text-ui-muted">{file.name}</span>}
            {problem === 'file' && (
              <span className="text-sub text-ui-danger-text">
                <FieldError>{t('templates.fileMissing')}</FieldError>
              </span>
            )}
            <Button type="submit" loading={upload.isPending} className="ml-auto">
              {t('templates.submit')}
            </Button>
          </div>
          <p aria-live="polite" className="m-0 text-sub text-ui-muted">
            {upload.isPending && t('templates.uploading')}
            {upload.isSuccess &&
              t(upload.data.unchanged ? 'templates.unchanged' : 'templates.uploaded', {
                name: upload.data.name,
                version: upload.data.version,
              })}
          </p>
          {upload.isError && (
            <Alert color="danger" live="assertive" title={issues.length > 0 ? t('templates.issues') : undefined}>
              {issues.length > 0 ? <IssueList issues={issues} /> : errorText(upload.error)}
            </Alert>
          )}
        </CardBody>
      </Card>
    </form>
  )
}
