import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  Checkbox,
  CheckboxGroup,
  Heading,
  IconButton,
  NativeSelect,
  SystemIcon,
  TextInput,
} from '@develma/ui'
import {
  presetSlots,
  templateFor,
  templateVars,
  type ConfigIssue,
  type PresetInfo,
  type ProfileConfig,
  type ShotDecl,
  type TemplateDoc,
  type TemplateInfo,
} from '@mintage/core/light'
import { useQueries } from '@tanstack/react-query'

import { request } from '../api.ts'
import { Issues } from '../components/feedback.tsx'
import { IssueField } from '../components/IssueField.tsx'
import { editorPath, queryKeys, templatePath } from '../queries.ts'
import { t } from '../strings.ts'
import { isObject, localizedValue, setLocalizedValue } from './edit.ts'

type Obj = Record<string, unknown>

export type ProfileFormProps = {
  project: string
  name: string
  profile: unknown
  presets: PresetInfo[]
  templates: TemplateInfo[]
  projectLocales: string[]
  /** 이 프로필의 이슈. path 는 `profiles.<이름>.` 을 뗀 것이고 프로필 자체의 이슈는 ''. */
  issues: ConfigIssue[]
  onPatch: (patch: Record<string, unknown>) => void
  onRename: () => void
  onRemove: () => void
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])

/** key 자리(그 아래 경로 포함)의 이슈 문구. */
function issuesAt(issues: ConfigIssue[], key: string): string[] {
  return issues.filter((i) => i.path === key || i.path.startsWith(`${key}.`)).map((i) => i.message)
}

/**
 * 고를 수 있는 값의 체크박스 묶음. 프로필에 목록이 없으면(undefined) 모두 쓰는 것이라 모두 체크로 보이고,
 * 다시 모두 체크하면 목록을 지운다 — 나중에 프로젝트 언어·프리셋 기기가 늘어도 따라가게.
 */
function Choices(props: {
  legend: string
  options: { value: string; label: string }[]
  selected: string[] | undefined
  issues: string[]
  onChange: (next: string[] | undefined) => void
}) {
  const { legend, options, selected, issues, onChange } = props
  const on = selected ?? options.map((o) => o.value)
  return (
    <IssueField label={legend} issues={issues}>
      <CheckboxGroup
        orientation="horizontal"
        value={on}
        onChange={(values) => {
          // 누른 차례가 아니라 보이는 차례로 저장한다.
          const next = options.map((o) => o.value).filter((v) => values.includes(v))
          onChange(next.length === options.length ? undefined : next)
        }}
      >
        {options.map((o) => (
          // 하나는 남아야 한다(빈 목록은 서버가 받지 않는다).
          <Checkbox key={o.value} value={o.value} isDisabled={on.length === 1 && on.includes(o.value)}>
            {o.label}
          </Checkbox>
        ))}
      </CheckboxGroup>
    </IssueField>
  )
}

/** 템플릿 id → 문서. 아직 못 받은(또는 못 읽은) 것은 빠진다. */
function useTemplateDocs(project: string, ids: string[]): Record<string, TemplateDoc> {
  const results = useQueries({
    queries: ids.map((id) => ({
      queryKey: queryKeys.templateDoc(project, id),
      queryFn: () => request<TemplateDoc>('GET', templatePath(project, id)),
    })),
  })
  const docs: Record<string, TemplateDoc> = {}
  ids.forEach((id, i) => {
    const doc = results[i]?.data
    if (doc) docs[id] = doc
  })
  return docs
}

const unique = (list: string[]) => [...new Set(list)]

/** 자리 → 원본 매핑에 한 칸을 넣거나 뺀다. 모두 비면 undefined. */
function setMapping(mapping: unknown, slot: string, ref: string): Obj | undefined {
  const next: Obj = { ...(isObject(mapping) ? mapping : {}) }
  if (ref === '') delete next[slot]
  else next[slot] = ref
  return Object.keys(next).length === 0 ? undefined : next
}

function setVar(vars: unknown, name: string, locale: string | null, text: string, locales: string[]): Obj | undefined {
  const next: Obj = { ...(isObject(vars) ? vars : {}) }
  const value = setLocalizedValue(next[name], locale, text, locales)
  if (value === undefined) delete next[name]
  else next[name] = value
  return Object.keys(next).length === 0 ? undefined : next
}

/** 프로필 폼. 프리셋의 축(언어·기기·장)과 종류(템플릿·custom)에 따라 칸을 보이고, 고친 필드만 onPatch 로 올린다. */
export function ProfileForm(props: ProfileFormProps) {
  const { project, name, presets, templates, projectLocales, issues, onPatch, onRename, onRemove } = props
  const profile: Obj = isObject(props.profile) ? props.profile : {}
  const presetId = typeof profile.preset === 'string' ? profile.preset : ''
  const preset = presets.find((p) => p.id === presetId)
  const isTemplate = preset?.kind === 'template'
  const isCustom = preset?.id === 'custom'
  const hasShots = Boolean(preset?.constraints) || Array.isArray(profile.shots)
  const shots = Array.isArray(profile.shots) ? profile.shots.map((s) => (isObject(s) ? s : {})) : []
  // 장마다 템플릿이 다를 수 있다(core templateFor: 장 → 프로필 → 프리셋 기본). 장의 칸은 그 장의 템플릿을,
  // 프로필의 칸(모든 장의 기본값)은 장들이 쓰는 템플릿을 모두 센다.
  const templateOf = (shot: Obj | undefined) =>
    preset ? templateFor(profile as ProfileConfig, shot as ShotDecl | undefined, preset) : undefined
  const shotTemplates = shots.map((shot) => templateOf(shot))
  const templateIds = unique(
    (shots.length > 0 ? shotTemplates : [templateOf(undefined)]).filter((id): id is string => typeof id === 'string' && id !== ''),
  )
  const docs = useTemplateDocs(project, templateIds)
  const slotsOf = (id: string | undefined) =>
    preset ? presetSlots(preset, id === undefined ? undefined : docs[id]).map((s) => s.slot) : []
  const varsOf = (id: string | undefined) => (id !== undefined && docs[id] ? templateVars(docs[id]) : [])
  const slots = templateIds.length > 0 ? unique(templateIds.flatMap(slotsOf)) : slotsOf(undefined)
  // 편집기 링크. 장이 있으면 첫 장의 조합으로 연다. 내장 템플릿이면 편집기가 먼저 복제를 묻는다.
  const firstShotId = typeof shots[0]?.id === 'string' ? shots[0].id : undefined
  const profileTemplate = shots.length > 0 ? shotTemplates[0] : templateOf(undefined)
  const varNames = unique([...templateIds.flatMap(varsOf), ...Object.keys(isObject(profile.vars) ? profile.vars : {})])
  const locales = preset?.localized ? (strings(profile.locales).length > 0 ? strings(profile.locales) : projectLocales) : []

  // 폼이 그리는 칸. 그 밖의 필드에 붙은 이슈는 위에 모아 보인다(JSON 보기에서 고친다).
  const rendered = new Set(['preset', 'vars', 'sources'])
  if (isTemplate) ['template', 'background'].forEach((k) => rendered.add(k))
  if (isCustom) ['size', 'format'].forEach((k) => rendered.add(k))
  if (preset?.localized) rendered.add('locales')
  if (preset?.devices) rendered.add('devices')
  if (hasShots) rendered.add('shots')
  const otherIssues = issues.filter((i) => !rendered.has(i.path.split('.')[0]!)).map((i) => i.message)

  /** 프리셋을 바꾸면 새 프리셋에 없는 칸(기기·크기·템플릿)을 함께 걷는다 — 폼에서 안 보이는 값이 남아 저장을 막지 않게. */
  function changePreset(id: string) {
    const next = presets.find((p) => p.id === id)
    const patch: Obj = { preset: id }
    if (!next?.devices) patch.devices = undefined
    if (next?.id !== 'custom') Object.assign(patch, { size: undefined, format: undefined })
    if (next?.kind !== 'template') Object.assign(patch, { template: undefined, background: undefined })
    onPatch(patch)
  }

  const size = Array.isArray(profile.size) ? profile.size : []
  const side = (i: number) => (typeof size[i] === 'number' ? String(size[i]) : '')
  function setSide(i: number, text: string) {
    const next = [Number(size[0]) || 0, Number(size[1]) || 0]
    next[i] = Number.parseInt(text, 10) || 0
    onPatch({ size: next })
  }

  function patchShot(index: number, patch: Obj) {
    onPatch({ shots: shots.map((s, i) => (i === index ? { ...s, ...patch } : s)) })
  }
  function addShot() {
    const ids = new Set(shots.map((s) => s.id))
    let n = shots.length + 1
    while (ids.has(`shot-${n}`)) n++
    onPatch({ shots: [...shots, { id: `shot-${n}` }] })
  }
  function removeShot(index: number) {
    const next = shots.filter((_, i) => i !== index)
    // 빈 목록은 서버가 받지 않는다. 장이 없으면 프로필 하나가 장 없이 한 벌을 만든다.
    onPatch({ shots: next.length === 0 ? undefined : next })
  }

  const templateOptions = [
    ...templates.filter((tp) => tp.builtin).map((tp) => `builtin/${tp.name}`),
    ...templates.filter((tp) => !tp.builtin).map((tp) => `project/${tp.name}`),
  ]
  const template = typeof profile.template === 'string' ? profile.template : ''
  if (template && !templateOptions.includes(template)) templateOptions.push(template)
  const varColumns = (names: string[], value: (name: string) => unknown) =>
    names.flatMap((v) => {
      const own = value(v)
      const ls: (string | null)[] = locales.length > 0 ? locales : isObject(own) ? Object.keys(own) : [null]
      return ls.map((l) => ({ name: v, locale: l }))
    })

  const grid = 'grid grid-cols-[repeat(auto-fit,minmax(min(220px,100%),1fr))] gap-4'
  const issue = (key: string) => issuesAt(issues, key)
  return (
    <Card role="region" aria-label={t('profile.edit')} className="min-w-0 flex-[4_1_560px] max-sm:basis-full">
      <CardHeader className="flex-wrap justify-between">
        <Heading level={2} size="title" className="font-mono wrap-anywhere">
          {name}
        </Heading>
        <div className="flex flex-wrap gap-2">
          {profileTemplate && (
            <Button color="neutral" size="sm" href={editorPath(project, profileTemplate, { profile: name, shot: firstShotId ?? null })}>
              {t('profile.editTemplate')}
            </Button>
          )}
          <Button color="neutral" size="sm" onClick={onRename}>
            {t('profile.rename')}
          </Button>
          <Button color="danger" size="sm" onClick={onRemove}>
            {t('profile.remove')}
          </Button>
        </div>
      </CardHeader>
      <CardBody className="flex flex-col gap-6">
        {otherIssues.length > 0 && (
          <Alert color="danger" title={t('profile.otherIssues')}>
            <Issues messages={otherIssues} />
          </Alert>
        )}

        <div className={grid}>
          <IssueField label={t('profile.preset')} issues={issue('preset')}>
            <NativeSelect className="w-full" value={presetId} onChange={(e) => changePreset(e.target.value)}>
              {!preset && <option value={presetId}>{t('profile.presetUnknown', { id: presetId })}</option>}
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title} ({p.id})
                </option>
              ))}
            </NativeSelect>
          </IssueField>
          {isTemplate && (
            <IssueField label={t('profile.template')} issues={issue('template')}>
              <NativeSelect className="w-full" value={template} onChange={(e) => onPatch({ template: e.target.value || undefined })}>
                <option value="">{t('profile.templateDefault', { id: preset.defaultTemplate ?? '—' })}</option>
                {templateOptions.map((id) => (
                  <option key={id} value={id}>
                    {id}
                  </option>
                ))}
              </NativeSelect>
            </IssueField>
          )}
          {isTemplate && (
            <IssueField label={t('profile.background')} issues={issue('background')} hint={t('profile.backgroundHint')}>
              <TextInput
                className="w-full"
                value={typeof profile.background === 'string' ? profile.background : ''}
                placeholder="#0F172A"
                spellCheck={false}
                onChange={(e) => onPatch({ background: e.target.value || undefined })}
              />
            </IssueField>
          )}
          {isCustom && (
            <>
              <IssueField label={t('profile.width')} issues={issue('size')}>
                <TextInput className="w-full" type="number" min={1} value={side(0)} onChange={(e) => setSide(0, e.target.value)} />
              </IssueField>
              <IssueField label={t('profile.height')} issues={issue('size')}>
                <TextInput className="w-full" type="number" min={1} value={side(1)} onChange={(e) => setSide(1, e.target.value)} />
              </IssueField>
              <IssueField label={t('profile.format')} issues={issue('format')}>
                <NativeSelect
                  className="w-full"
                  value={profile.format === 'jpeg' ? 'jpeg' : 'png'}
                  onChange={(e) => onPatch({ format: e.target.value === 'png' ? undefined : e.target.value })}
                >
                  <option value="png">PNG</option>
                  <option value="jpeg">JPEG</option>
                </NativeSelect>
              </IssueField>
            </>
          )}
        </div>

        {preset?.localized && projectLocales.length > 0 && (
          <Choices
            legend={t('profile.locales')}
            options={projectLocales.map((l) => ({ value: l, label: l }))}
            selected={strings(profile.locales).length > 0 ? strings(profile.locales) : undefined}
            issues={issue('locales')}
            onChange={(next) => onPatch({ locales: next })}
          />
        )}

        {preset?.devices && (
          <Choices
            legend={t('profile.devices')}
            options={Object.entries(preset.devices).map(([id, d]) => ({ value: id, label: `${d.title} · ${d.width}×${d.height}` }))}
            selected={strings(profile.devices).length > 0 ? strings(profile.devices) : undefined}
            issues={issue('devices')}
            onChange={(next) => onPatch({ devices: next })}
          />
        )}

        {slots.length > 0 && (
          <div className="flex flex-col gap-3">
            <Heading level={3} size="title">
              {t('profile.sources')}
            </Heading>
            <div className={grid}>
              {slots.map((slot) => (
                <IssueField key={slot} label={t('profile.sourceFor', { slot })} issues={issue(`sources.${slot}`)}>
                  <TextInput
                    className="w-full"
                    value={isObject(profile.sources) && typeof profile.sources[slot] === 'string' ? profile.sources[slot] : ''}
                    placeholder={slot}
                    spellCheck={false}
                    onChange={(e) => onPatch({ sources: setMapping(profile.sources, slot, e.target.value) })}
                  />
                </IssueField>
              ))}
            </div>
            <p className="m-0 text-sub text-ui-muted">{t('profile.sourcesHint')}</p>
            {issue('sources').length > 0 && <Issues messages={issue('sources')} />}
          </div>
        )}

        {varNames.length > 0 && (
          <div className="flex flex-col gap-3">
            <Heading level={3} size="title">
              {t('profile.vars')}
            </Heading>
            <div className={grid}>
              {varColumns(varNames, (v) => (isObject(profile.vars) ? profile.vars[v] : undefined)).map(({ name: v, locale }) => (
                <IssueField key={`${v}\u0000${locale}`} label={locale === null ? v : `${v} · ${locale}`} issues={issue(`vars.${v}`)}>
                  <TextInput
                    className="w-full"
                    value={localizedValue(isObject(profile.vars) ? profile.vars[v] : undefined, locale)}
                    placeholder={t('profile.empty')}
                    onChange={(e) => onPatch({ vars: setVar(profile.vars, v, locale, e.target.value, locales) })}
                  />
                </IssueField>
              ))}
            </div>
            <p className="m-0 text-sub text-ui-muted">{t('profile.varsHint')}</p>
          </div>
        )}

        {hasShots && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Heading level={3} size="title">
                {preset?.constraints?.maxCount !== undefined
                  ? t('profile.shotsMax', { n: shots.length, max: preset.constraints.maxCount })
                  : t('profile.shots', { n: shots.length })}
              </Heading>
              <Button
                size="sm"
                color="neutral"
                disabled={preset?.constraints?.maxCount !== undefined && shots.length >= preset.constraints.maxCount}
                onClick={addShot}
              >
                {t('profile.addShot')}
              </Button>
            </div>
            {issue('shots').length > 0 && <Issues messages={issue('shots')} />}
            <ol className="m-0 flex list-none flex-col gap-3 p-0">
              {shots.map((shot, index) => {
                const id = typeof shot.id === 'string' ? shot.id : ''
                const label = id || String(index + 1)
                const shotSlots = slotsOf(shotTemplates[index])
                const shotVars = unique([...varsOf(shotTemplates[index]), ...Object.keys(isObject(shot.vars) ? shot.vars : {})])
                return (
                  <li key={index} className="flex flex-col gap-4 rounded-ui border border-ui-border p-4">
                    <div className="flex flex-wrap items-end gap-2">
                      <IssueField
                        label={t('profile.shotId', { n: index + 1 })}
                        issues={issue(`shots.${index}.id`)}
                        className="flex-[1_1_140px]"
                      >
                        <TextInput
                          className="w-full"
                          value={id}
                          spellCheck={false}
                          onChange={(e) => patchShot(index, { id: e.target.value })}
                        />
                      </IssueField>
                      {id && shotTemplates[index] && (
                        <Button
                          color="neutral"
                          aria-label={t('profile.editShotTemplate', { shot: id })}
                          href={editorPath(project, shotTemplates[index]!, { profile: name, shot: id })}
                        >
                          {t('profile.editTemplate')}
                        </Button>
                      )}
                      <IconButton
                        label={t('profile.removeShot', { id: label })}
                        icon={<SystemIcon name="close" />}
                        onClick={() => removeShot(index)}
                      />
                    </div>
                    <div className={grid}>
                      {shotSlots.map((slot) => (
                        <IssueField
                          key={`s-${slot}`}
                          label={t('profile.shotSource', { shot: label, slot })}
                          issues={issue(`shots.${index}.sources.${slot}`)}
                        >
                          <TextInput
                            className="w-full"
                            value={isObject(shot.sources) && typeof shot.sources[slot] === 'string' ? shot.sources[slot] : ''}
                            placeholder={
                              isObject(profile.sources) && typeof profile.sources[slot] === 'string' ? profile.sources[slot] : slot
                            }
                            spellCheck={false}
                            onChange={(e) => patchShot(index, { sources: setMapping(shot.sources, slot, e.target.value) })}
                          />
                        </IssueField>
                      ))}
                      {varColumns(shotVars, (v) => (isObject(shot.vars) ? shot.vars[v] : undefined)).map(({ name: v, locale }) => (
                        <IssueField
                          key={`v-${v}\u0000${locale}`}
                          label={locale === null ? `${label} · ${v}` : `${label} · ${v} · ${locale}`}
                          issues={issue(`shots.${index}.vars.${v}`)}
                        >
                          <TextInput
                            className="w-full"
                            value={localizedValue(isObject(shot.vars) ? shot.vars[v] : undefined, locale)}
                            placeholder={t('profile.empty')}
                            onChange={(e) => patchShot(index, { vars: setVar(shot.vars, v, locale, e.target.value, locales) })}
                          />
                        </IssueField>
                      ))}
                    </div>
                  </li>
                )
              })}
            </ol>
          </div>
        )}
      </CardBody>
    </Card>
  )
}
