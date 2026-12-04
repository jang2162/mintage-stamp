import type { ConfigSaveResponse, ProfileConfig, ProjectConfig, TemplateDoc, TemplateSaveResponse } from '@mintage/core/light'
import { useCallback, useRef, useState } from 'react'

import { ApiRequestError, request } from '../api.ts'
import { seg } from '../queries.ts'
import { t } from '../strings.ts'

/** 편집 기록의 깊이. 넘으면 가장 오래된 단계부터 버린다. */
export const HISTORY_LIMIT = 100

/** 편집기가 보는 조합. shot·device 는 그 축이 없는 프로필이면 없다. */
export type Combo = { profile: string; shot?: string; locale: string; device?: string }

export type EditorState = {
  template: TemplateDoc
  /** null 이면 아직 서버에 없는 템플릿이라 첫 저장은 만들기(If-None-Match: *)다. */
  templateVersion: number | null
  config: ProjectConfig
  configVersion: number
  /** 고른 레이어의 번호(template.layers 의 순서). */
  selection: number[]
  combo: Combo
  /** 마지막으로 불러오거나 저장한 판과 다른가. 되돌려 같은 문서가 되면 다시 false 다. */
  dirty: { template: boolean; config: boolean }
}

export type SaveOutcome = 'saved' | 'skipped' | 'conflict' | 'error'
export type SaveResult = { template: SaveOutcome; config: SaveOutcome; message?: string }

export type EditorInit = {
  template: TemplateDoc
  templateVersion: number | null
  config: ProjectConfig
  configVersion: number
  combo: Combo
  /** 서버의 설정 판. config 가 이미 고친 초안(내장 템플릿을 복제해 장의 템플릿을 바꾼 것 등)일 때 준다 — 처음부터 dirty 다. */
  savedConfig?: ProjectConfig
}

type Kind = 'template' | 'config'

// 기록에는 문서만 넣는다. 판 번호·조합은 기록 밖에 둬야 저장한 뒤 되돌려도 옛 판으로 If-Match 를 보내지 않는다.
type Snapshot = { template: TemplateDoc; config: ProjectConfig; selection: number[] }
type Entry = { doc: Snapshot; label: string }

type Store = {
  past: Entry[]
  present: Snapshot
  future: Entry[]
  /** 마지막으로 불러오거나 저장한 문서. dirty 는 이것과 같은 객체인지로 판정한다(편집 함수는 바뀐 곳만 새 객체로 만든다). */
  saved: { template: TemplateDoc; config: ProjectConfig }
  templateVersion: number | null
  configVersion: number
  combo: Combo
  /** 412 를 받은 문서와 그때 서버가 알린 판. */
  conflicts: Partial<Record<Kind, number | null>>
  /** 마지막 기록 단계를 만든 변경의 합치기 키. 같은 키로 이어지는 변경은 그 단계에 합쳐진다. */
  merge: string | null
}

function createStore(init: EditorInit): Store {
  return {
    past: [],
    present: { template: init.template, config: init.config, selection: [] },
    future: [],
    saved: { template: init.template, config: init.savedConfig ?? init.config },
    templateVersion: init.templateVersion,
    configVersion: init.configVersion,
    combo: init.combo,
    conflicts: {},
    merge: null,
  }
}

function stateOf(store: Store): EditorState {
  const { present, saved } = store
  return {
    ...present,
    templateVersion: store.templateVersion,
    configVersion: store.configVersion,
    combo: store.combo,
    dirty: { template: present.template !== saved.template, config: present.config !== saved.config },
  }
}

function push(store: Store, doc: Snapshot, label: string): Store {
  const past = [...store.past, { doc: store.present, label }]
  return { ...store, past: past.slice(-HISTORY_LIMIT), present: doc, future: [], merge: null }
}

function applyChange(store: Store, change: (s: EditorState) => EditorState, label: string, merge?: string): Store {
  const next = change(stateOf(store))
  const doc: Snapshot = { template: next.template, config: next.config, selection: next.selection }
  // 선택만 바뀌었으면 되돌리기 단계로 남기지 않는다.
  if (doc.template === store.present.template && doc.config === store.present.config) {
    return { ...store, present: doc, combo: next.combo }
  }
  // 글자 입력처럼 잇따르는 변경은 한 단계로 합친다 — 글자마다 단계가 생기면 되돌리기가 글자 하나씩 돌아간다.
  if (merge !== undefined && store.merge === merge && store.past.length > 0) {
    return { ...store, present: doc, future: [], combo: next.combo }
  }
  return { ...push(store, doc, label), combo: next.combo, merge: merge ?? null }
}

function undoStore(store: Store): Store {
  const last = store.past.at(-1)
  if (!last) return store
  return {
    ...store,
    past: store.past.slice(0, -1),
    present: last.doc,
    future: [{ doc: store.present, label: last.label }, ...store.future],
    merge: null,
  }
}

function redoStore(store: Store): Store {
  const [next, ...rest] = store.future
  if (!next) return store
  return {
    ...store,
    past: [...store.past, { doc: store.present, label: next.label }].slice(-HISTORY_LIMIT),
    present: next.doc,
    future: rest,
    merge: null,
  }
}

/** 조합의 장(없으면 프로필)이 쓰는 템플릿을 바꾼 새 설정. 입력은 고치지 않는다. */
export function setTemplateAt(config: ProjectConfig, at: { profile: string; shot?: string }, id: string): ProjectConfig {
  const profile = config.profiles[at.profile]
  if (!profile) throw new Error(`알 수 없는 프로필입니다: ${at.profile}`)
  let next: ProfileConfig = { ...profile, template: id }
  if (profile.shots && at.shot !== undefined) {
    const i = profile.shots.findIndex((s) => s.id === at.shot)
    if (i < 0) throw new Error(`프로필 ${at.profile} 에 없는 장입니다: ${at.shot}`)
    const shots = [...profile.shots]
    shots[i] = { ...shots[i]!, template: id }
    next = { ...profile, shots }
  }
  return { ...config, profiles: { ...config.profiles, [at.profile]: next } }
}

type Outcome = { outcome: SaveOutcome; version?: number; conflict?: number | null; message?: string }

async function put(path: string, doc: unknown, precondition: Record<string, string>): Promise<Outcome> {
  try {
    const res = await request<TemplateSaveResponse | ConfigSaveResponse>('PUT', path, { body: doc, headers: precondition })
    return { outcome: 'saved', version: res.version }
  } catch (err) {
    if (err instanceof ApiRequestError && err.status === 412) {
      return { outcome: 'conflict', conflict: typeof err.body.version === 'number' ? err.body.version : null, message: err.message }
    }
    return { outcome: 'error', message: err instanceof ApiRequestError ? err.message : t('error.network') }
  }
}

export type Editor = {
  state: EditorState
  /** merge 를 주면 바로 앞 단계가 같은 merge 로 만들어졌을 때 새 단계 대신 그 단계에 합친다. */
  apply: (change: (s: EditorState) => EditorState, label: string, merge?: string) => void
  undo: () => void
  redo: () => void
  canUndo: boolean
  canRedo: boolean
  /** 되돌리기·다시 하기가 되돌릴 변경의 이름. */
  undoLabel: string | null
  redoLabel: string | null
  setCombo: (combo: Combo) => void
  /** 렌더를 기다리지 않은 지금의 상태. 같은 이벤트 안에서 apply 한 뒤 읽는다. */
  peek: () => EditorState
  /** 바뀐 것만 저장한다. 템플릿 먼저, 설정 다음, 각각 If-Match. 템플릿이 실패하면 설정은 건너뛴다. 편집은 그대로 남는다. */
  save: () => Promise<SaveResult>
  saving: boolean
  /** 412 를 받은 문서와 서버가 알린 판(모르면 null). */
  conflicts: Partial<Record<Kind, number | null>>
  /**
   * 412 를 푼다. mine 은 내 문서를 그 서버 판 위에 놓아 다음 저장이 그 판을 If-Match 로 보낸다(서버에만 있던 변경은 덮는다).
   * server 는 서버 판으로 바꾼다(되돌리기 단계로 남는다).
   */
  rebase: (kind: Kind, server: { doc: TemplateDoc | ProjectConfig; version: number }, keep: 'mine' | 'server') => void
}

/** 편집기의 문서·기록·저장. project 의 템플릿 project/<name> 과 그 프로젝트 설정을 함께 고친다. */
export function useEditor({ project, name, init }: { project: string; name: string; init: EditorInit }): Editor {
  const [store, setStore] = useState(() => createStore(init))
  // save 는 await 사이에도 최신 문서를 봐야 한다. 렌더마다 맞추면 저장 중 편집이 저장 결과에 덮이지 않는다.
  const ref = useRef(store)
  ref.current = store
  const [saving, setSaving] = useState(false)

  const update = useCallback((fn: (s: Store) => Store) => {
    ref.current = fn(ref.current)
    setStore(ref.current)
  }, [])

  const apply = useCallback(
    (change: (s: EditorState) => EditorState, label: string, merge?: string) => update((s) => applyChange(s, change, label, merge)),
    [update],
  )
  const undo = useCallback(() => update(undoStore), [update])
  const redo = useCallback(() => update(redoStore), [update])
  const setCombo = useCallback((combo: Combo) => update((s) => ({ ...s, combo })), [update])

  const save = useCallback(async (): Promise<SaveResult> => {
    setSaving(true)
    const messages: string[] = []
    const result: SaveResult = { template: 'skipped', config: 'skipped' }
    try {
      const at = ref.current
      if (at.present.template !== at.saved.template) {
        const doc = at.present.template
        const precondition: Record<string, string> =
          at.templateVersion === null ? { 'If-None-Match': '*' } : { 'If-Match': `"v${at.templateVersion}"` }
        const r = await put(`/projects/${seg(project)}/templates/${seg(name)}`, doc, precondition)
        result.template = r.outcome
        if (r.message) messages.push(r.message)
        update((s) =>
          r.outcome === 'saved'
            ? { ...s, saved: { ...s.saved, template: doc }, templateVersion: r.version!, conflicts: without(s.conflicts, 'template') }
            : r.outcome === 'conflict'
              ? { ...s, conflicts: { ...s.conflicts, template: r.conflict ?? null } }
              : s,
        )
      }
      // 템플릿이 저장되지 않았으면 설정도 보내지 않는다(R79) — 설정이 방금 복제하거나 고친 템플릿을 가리킬 수 있다.
      // 설정은 'skipped' 로 알리고 편집은 남으므로 템플릿을 푼 뒤 다시 저장하면 함께 간다.
      const templateFailed = result.template === 'conflict' || result.template === 'error'
      const now = ref.current
      if (!templateFailed && now.present.config !== now.saved.config) {
        const doc = now.present.config
        const r = await put(`/projects/${seg(project)}/config`, doc, { 'If-Match': `"v${now.configVersion}"` })
        result.config = r.outcome
        if (r.message) messages.push(r.message)
        update((s) =>
          r.outcome === 'saved'
            ? { ...s, saved: { ...s.saved, config: doc }, configVersion: r.version!, conflicts: without(s.conflicts, 'config') }
            : r.outcome === 'conflict'
              ? { ...s, conflicts: { ...s.conflicts, config: r.conflict ?? null } }
              : s,
        )
      }
    } finally {
      setSaving(false)
    }
    return messages.length > 0 ? { ...result, message: messages.join(' · ') } : result
  }, [project, name, update])

  const rebase = useCallback<Editor['rebase']>(
    (kind, server, keep) =>
      update((s) => {
        const versioned = kind === 'template' ? { templateVersion: server.version } : { configVersion: server.version }
        const saved = { ...s.saved, [kind]: server.doc }
        const base = { ...s, ...versioned, saved, conflicts: without(s.conflicts, kind) }
        if (keep === 'mine') return base
        const doc = { ...s.present, [kind]: server.doc }
        if (kind === 'template') doc.selection = []
        return push(base, doc, t('editor.useServer'))
      }),
    [update],
  )

  return {
    state: stateOf(store),
    apply,
    undo,
    redo,
    canUndo: store.past.length > 0,
    canRedo: store.future.length > 0,
    undoLabel: store.past.at(-1)?.label ?? null,
    redoLabel: store.future[0]?.label ?? null,
    setCombo,
    peek: () => stateOf(ref.current),
    save,
    saving,
    conflicts: store.conflicts,
    rebase,
  }
}

function without<T extends object>(obj: T, key: keyof T): T {
  const next = { ...obj }
  delete next[key]
  return next
}
