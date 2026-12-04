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
import { useId, type ReactNode } from 'react'
import { Link } from 'react-router'

import { request } from '../api.ts'
import { editorPath, queryKeys, templatePath } from '../queries.ts'
import { t } from '../strings.ts'
import { isObject, localizedValue, setLocalizedValue } from './edit.ts'

type Obj = Record<string, unknown>
type A11y = { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string }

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

/** 라벨·입력·도움말·이슈를 한 칸으로. 이슈가 있으면 입력이 aria-invalid 이고 이슈 문구를 설명으로 읽힌다. */
function Field(props: { label: string; issues?: string[]; hint?: string; className?: string; children: (a11y: A11y) => ReactNode }) {
  const { label, issues = [], hint, className = '', children } = props
  const id = useId()
  const hintId = `${id}-hint`
  const issueId = `${id}-issue`
  const a11y: A11y = { id }
  if (issues.length > 0) {
    a11y['aria-invalid'] = true
    a11y['aria-describedby'] = issueId
  } else if (hint) {
    a11y['aria-describedby'] = hintId
  }
  return (
    <div className={`flex min-w-0 flex-col gap-1.5 text-[13px] text-soft ${className}`}>
      <label htmlFor={id}>{label}</label>
      {children(a11y)}
      {hint && issues.length === 0 && (
        <span id={hintId} className="text-xs text-muted">
          {hint}
        </span>
      )}
      {issues.length > 0 && <Issues id={issueId} messages={issues} />}
    </div>
  )
}

export function Issues({ id, messages }: { id?: string; messages: string[] }) {
  return (
    <span id={id} className="flex flex-col gap-0.5 text-[13px] text-danger">
      {messages.map((m, i) => (
        <span key={i}>⚠ {m}</span>
      ))}
    </span>
  )
}

/**
 * 고를 수 있는 값의 체크박스 묶음. 프로필에 목록이 없으면(undefined) 모두 쓰는 것이라 모두 체크로 보이고,
 * 다시 모두 체크하면 목록을 지운다 — 나중에 프로젝트 언어·프리셋 기기가 늘어도 따라가게.
 */
function ChoiceGroup(props: {
  legend: string
  options: { value: string; label: string }[]
  selected: string[] | undefined
  issues: string[]
  onChange: (next: string[] | undefined) => void
}) {
  const { legend, options, selected, issues, onChange } = props
  const issueId = useId()
  const on = new Set(selected ?? options.map((o) => o.value))
  function toggle(value: string, checked: boolean) {
    const next = options.map((o) => o.value).filter((v) => (v === value ? checked : on.has(v)))
    onChange(next.length === options.length ? undefined : next)
  }
  return (
    <fieldset
      aria-describedby={issues.length > 0 ? issueId : undefined}
      className="m-0 flex flex-wrap gap-x-5 gap-y-2 rounded-[10px] border border-line px-4 py-3.5"
    >
      <legend className="px-1.5 text-[13px] text-soft">{legend}</legend>
      {options.map((o) => (
        <label key={o.value} className="flex min-h-[44px] items-center gap-2 text-[13px] text-soft">
          <input
            type="checkbox"
            className="h-[18px] w-[18px]"
            checked={on.has(o.value)}
            // 하나는 남아야 한다(빈 목록은 서버가 받지 않는다).
            disabled={on.has(o.value) && on.size === 1}
            onChange={(e) => toggle(o.value, e.target.checked)}
          />
          {o.label}
        </label>
      ))}
      {issues.length > 0 && (
        <span className="basis-full">
          <Issues id={issueId} messages={issues} />
        </span>
      )}
    </fieldset>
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

  return (
    <section aria-label={t('profile.edit')} className="card box-border flex min-w-0 flex-[4_1_560px] flex-col gap-5 p-[22px]">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <h2 className="m-0 font-mono text-lg font-medium break-all">{name}</h2>
        <div className="flex flex-wrap gap-2.5">
          {profileTemplate && (
            <Link className="btn" to={editorPath(project, profileTemplate, { profile: name, shot: firstShotId ?? null })}>
              {t('profile.editTemplate')}
            </Link>
          )}
          <button type="button" className="btn" onClick={onRename}>
            {t('profile.rename')}
          </button>
          <button type="button" className="btn btn-danger" onClick={onRemove}>
            {t('profile.remove')}
          </button>
        </div>
      </div>

      {otherIssues.length > 0 && (
        <div className="rounded-lg bg-danger-bg px-3 py-2">
          <span className="sr-only">{t('profile.otherIssues')}</span>
          <Issues messages={otherIssues} />
        </div>
      )}

      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4">
        <Field label={t('profile.preset')} issues={issuesAt(issues, 'preset')}>
          {(a11y) => (
            <select {...a11y} className="field" value={presetId} onChange={(e) => changePreset(e.target.value)}>
              {!preset && <option value={presetId}>{t('profile.presetUnknown', { id: presetId })}</option>}
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title} ({p.id})
                </option>
              ))}
            </select>
          )}
        </Field>
        {isTemplate && (
          <Field label={t('profile.template')} issues={issuesAt(issues, 'template')}>
            {(a11y) => (
              <select
                {...a11y}
                className="field font-mono"
                value={template}
                onChange={(e) => onPatch({ template: e.target.value || undefined })}
              >
                <option value="">{t('profile.templateDefault', { id: preset.defaultTemplate ?? '—' })}</option>
                {templateOptions.map((id) => (
                  <option key={id} value={id}>
                    {id}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        {isTemplate && (
          <Field label={t('profile.background')} issues={issuesAt(issues, 'background')} hint={t('profile.backgroundHint')}>
            {(a11y) => (
              <input
                {...a11y}
                className="field font-mono"
                value={typeof profile.background === 'string' ? profile.background : ''}
                placeholder="#0F172A"
                spellCheck={false}
                onChange={(e) => onPatch({ background: e.target.value || undefined })}
              />
            )}
          </Field>
        )}
        {isCustom && (
          <>
            <Field label={t('profile.width')} issues={issuesAt(issues, 'size')}>
              {(a11y) => (
                <input
                  {...a11y}
                  className="field font-mono"
                  type="number"
                  min={1}
                  value={side(0)}
                  onChange={(e) => setSide(0, e.target.value)}
                />
              )}
            </Field>
            <Field label={t('profile.height')} issues={issuesAt(issues, 'size')}>
              {(a11y) => (
                <input
                  {...a11y}
                  className="field font-mono"
                  type="number"
                  min={1}
                  value={side(1)}
                  onChange={(e) => setSide(1, e.target.value)}
                />
              )}
            </Field>
            <Field label={t('profile.format')} issues={issuesAt(issues, 'format')}>
              {(a11y) => (
                <select
                  {...a11y}
                  className="field"
                  value={profile.format === 'jpeg' ? 'jpeg' : 'png'}
                  onChange={(e) => onPatch({ format: e.target.value === 'png' ? undefined : e.target.value })}
                >
                  <option value="png">PNG</option>
                  <option value="jpeg">JPEG</option>
                </select>
              )}
            </Field>
          </>
        )}
      </div>

      {preset?.localized && projectLocales.length > 0 && (
        <ChoiceGroup
          legend={t('profile.locales')}
          options={projectLocales.map((l) => ({ value: l, label: l }))}
          selected={strings(profile.locales).length > 0 ? strings(profile.locales) : undefined}
          issues={issuesAt(issues, 'locales')}
          onChange={(next) => onPatch({ locales: next })}
        />
      )}

      {preset?.devices && (
        <ChoiceGroup
          legend={t('profile.devices')}
          options={Object.entries(preset.devices).map(([id, d]) => ({ value: id, label: `${d.title} · ${d.width}×${d.height}` }))}
          selected={strings(profile.devices).length > 0 ? strings(profile.devices) : undefined}
          issues={issuesAt(issues, 'devices')}
          onChange={(next) => onPatch({ devices: next })}
        />
      )}

      {slots.length > 0 && (
        <div className="flex flex-col gap-2.5">
          <h3 className="m-0 text-sm">{t('profile.sources')}</h3>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4">
            {slots.map((slot) => (
              <Field key={slot} label={t('profile.sourceFor', { slot })} issues={issuesAt(issues, `sources.${slot}`)}>
                {(a11y) => (
                  <input
                    {...a11y}
                    className="field font-mono"
                    value={isObject(profile.sources) && typeof profile.sources[slot] === 'string' ? profile.sources[slot] : ''}
                    placeholder={slot}
                    spellCheck={false}
                    onChange={(e) => onPatch({ sources: setMapping(profile.sources, slot, e.target.value) })}
                  />
                )}
              </Field>
            ))}
          </div>
          <p className="m-0 text-xs text-muted">{t('profile.sourcesHint')}</p>
          {issuesAt(issues, 'sources').length > 0 && <Issues messages={issuesAt(issues, 'sources')} />}
        </div>
      )}

      {varNames.length > 0 && (
        <div className="flex flex-col gap-2.5">
          <h3 className="m-0 text-sm">{t('profile.vars')}</h3>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4">
            {varColumns(varNames, (v) => (isObject(profile.vars) ? profile.vars[v] : undefined)).map(({ name: v, locale }) => (
              <Field key={`${v}\u0000${locale}`} label={locale === null ? v : `${v} · ${locale}`} issues={issuesAt(issues, `vars.${v}`)}>
                {(a11y) => (
                  <input
                    {...a11y}
                    className="field"
                    value={localizedValue(isObject(profile.vars) ? profile.vars[v] : undefined, locale)}
                    placeholder={t('profile.empty')}
                    onChange={(e) => onPatch({ vars: setVar(profile.vars, v, locale, e.target.value, locales) })}
                  />
                )}
              </Field>
            ))}
          </div>
          <p className="m-0 text-xs text-muted">{t('profile.varsHint')}</p>
        </div>
      )}

      {hasShots && (
        <div className="flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="m-0 text-sm">
              {preset?.constraints?.maxCount !== undefined
                ? t('profile.shotsMax', { n: shots.length, max: preset.constraints.maxCount })
                : t('profile.shots', { n: shots.length })}
            </h3>
            <button
              type="button"
              className="btn"
              disabled={preset?.constraints?.maxCount !== undefined && shots.length >= preset.constraints.maxCount}
              onClick={addShot}
            >
              {t('profile.addShot')}
            </button>
          </div>
          {issuesAt(issues, 'shots').length > 0 && <Issues messages={issuesAt(issues, 'shots')} />}
          <ol className="m-0 flex list-none flex-col gap-3 p-0">
            {shots.map((shot, index) => {
              const id = typeof shot.id === 'string' ? shot.id : ''
              const label = id || String(index + 1)
              const shotSlots = slotsOf(shotTemplates[index])
              const shotVars = unique([...varsOf(shotTemplates[index]), ...Object.keys(isObject(shot.vars) ? shot.vars : {})])
              return (
                <li key={index} className="flex flex-col gap-3 rounded-[10px] border border-line p-3.5">
                  <div className="flex flex-wrap items-end gap-3">
                    <Field
                      label={t('profile.shotId', { n: index + 1 })}
                      issues={issuesAt(issues, `shots.${index}.id`)}
                      className="flex-[1_1_140px]"
                    >
                      {(a11y) => (
                        <input
                          {...a11y}
                          className="field font-mono"
                          value={id}
                          spellCheck={false}
                          onChange={(e) => patchShot(index, { id: e.target.value })}
                        />
                      )}
                    </Field>
                    {id && shotTemplates[index] && (
                      <Link
                        className="btn"
                        aria-label={t('profile.editShotTemplate', { shot: id })}
                        to={editorPath(project, shotTemplates[index]!, { profile: name, shot: id })}
                      >
                        {t('profile.editTemplate')}
                      </Link>
                    )}
                    <button
                      type="button"
                      className="btn"
                      aria-label={t('profile.removeShot', { id: label })}
                      onClick={() => removeShot(index)}
                    >
                      ✕
                    </button>
                  </div>
                  <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-3">
                    {shotSlots.map((slot) => (
                      <Field
                        key={`s-${slot}`}
                        label={t('profile.shotSource', { shot: label, slot })}
                        issues={issuesAt(issues, `shots.${index}.sources.${slot}`)}
                      >
                        {(a11y) => (
                          <input
                            {...a11y}
                            className="field font-mono"
                            value={isObject(shot.sources) && typeof shot.sources[slot] === 'string' ? shot.sources[slot] : ''}
                            placeholder={
                              isObject(profile.sources) && typeof profile.sources[slot] === 'string' ? profile.sources[slot] : slot
                            }
                            spellCheck={false}
                            onChange={(e) => patchShot(index, { sources: setMapping(shot.sources, slot, e.target.value) })}
                          />
                        )}
                      </Field>
                    ))}
                    {varColumns(shotVars, (v) => (isObject(shot.vars) ? shot.vars[v] : undefined)).map(({ name: v, locale }) => (
                      <Field
                        key={`v-${v}\u0000${locale}`}
                        label={locale === null ? `${label} · ${v}` : `${label} · ${v} · ${locale}`}
                        issues={issuesAt(issues, `shots.${index}.vars.${v}`)}
                      >
                        {(a11y) => (
                          <input
                            {...a11y}
                            className="field"
                            value={localizedValue(isObject(shot.vars) ? shot.vars[v] : undefined, locale)}
                            placeholder={t('profile.empty')}
                            onChange={(e) => patchShot(index, { vars: setVar(shot.vars, v, locale, e.target.value, locales) })}
                          />
                        )}
                      </Field>
                    ))}
                  </div>
                </li>
              )
            })}
          </ol>
        </div>
      )}
    </section>
  )
}
