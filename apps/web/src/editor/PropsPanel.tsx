import {
  setShotSource,
  setTextValue,
  sourceRef,
  type AssetInfo,
  type FontInfo,
  type ImageLayer,
  type Layer,
  type LinearGradient,
  type RectLayer,
  type TextLayer,
  type TemplateDoc,
} from '@mintage/core/light'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState, type ReactNode, type Ref } from 'react'

import { ApiRequestError, request } from '../api.ts'
import { queryKeys, seg } from '../queries.ts'
import { t } from '../strings.ts'
import { comboVars } from './combo.ts'
import { freeSlotName, layerLabel, updateLayer, withField } from './layers.ts'
import type { Editor } from './state.ts'
import { usePendingEdit } from './pending.ts'

/** 고른 레이어에서 포커스를 옮길 입력. 비어 있는 조합 패널이 그 조합으로 옮긴 뒤 요청한다. */
export type FocusTarget = 'text' | 'capture'

const WEIGHTS = [100, 200, 300, 400, 500, 600, 700, 800, 900] as const

/**
 * 고른 레이어 하나의 속성. 숫자·글자 입력은 Enter 나 포커스를 떠날 때 한 번 반영해 편집 기록이 글자마다 쌓이지 않는다.
 * 문구는 템플릿이 아니라 설정(고른 장·언어의 값)을 고친다.
 */
export function PropsPanel(props: {
  project: string
  editor: Editor
  readOnly: boolean
  focus: FocusTarget | null
  onFocused: () => void
  /** 자산 파일을 올리고 해시를 돌려준다. 실패하면 null(편집기가 이유를 보인다). */
  uploadAsset: (file: File) => Promise<string | null>
}) {
  const { editor, readOnly } = props
  const { template, selection } = editor.state
  const index = selection.length === 1 ? selection[0]! : null
  const layer = index !== null ? template.layers[index] : undefined

  return (
    <section aria-label={t('editor.props')} className="flex flex-col gap-3.5">
      <h2 className="m-0 text-sm font-semibold">
        {layer ? t('editor.propsOf', { kind: t(`editor.layer.${layer.type}`) }) : t('editor.props')}
      </h2>
      {layer && index !== null ? (
        <LayerProps key={index} {...props} index={index} layer={layer} readOnly={readOnly} />
      ) : selection.length > 1 ? (
        <p className="m-0 text-[13px] text-muted">{t('editor.multiPicked', { n: selection.length })}</p>
      ) : (
        <p className="m-0 text-[13px] text-muted">{t('editor.pickLayer')}</p>
      )}
    </section>
  )
}

function LayerProps(props: {
  project: string
  editor: Editor
  readOnly: boolean
  index: number
  layer: Layer
  focus: FocusTarget | null
  onFocused: () => void
  uploadAsset: (file: File) => Promise<string | null>
}) {
  const { editor, readOnly, index, layer } = props
  const change = (fn: (l: Layer) => Layer) => editor.apply((s) => updateLayer(s, index, fn), t('editor.changeLabel'))
  const set = (key: string, value: unknown) => change((l) => withField(l, key, value))

  return (
    <fieldset disabled={readOnly} className="m-0 flex min-w-0 flex-col gap-3.5 border-0 p-0">
      <legend className="sr-only">{layerLabel(layer)}</legend>
      <Geometry layer={layer} set={set} />
      <div className="grid grid-cols-2 gap-2">
        <NumField label={t('editor.prop.rotate')} value={layer.rotate} optional onCommit={(v) => set('rotate', v)} />
        <NumField
          label={t('editor.prop.opacity')}
          value={layer.opacity}
          optional
          onCommit={(v) => set('opacity', v === undefined ? undefined : Math.min(1, Math.max(0, v)))}
        />
      </div>
      <label className="flex items-center gap-2 text-xs text-soft">
        <input type="checkbox" checked={layer.locked === true} onChange={(e) => set('locked', e.target.checked ? true : undefined)} />
        {t('editor.prop.locked')}
      </label>
      {layer.type === 'text' && <TextProps {...props} layer={layer} change={change} set={set} />}
      {layer.type === 'rect' && <RectProps layer={layer} change={change} set={set} />}
      {layer.type === 'image' && <ImageProps {...props} layer={layer} change={change} set={set} />}
      {layer.type === 'device-frame' && (
        <TextField label={t('editor.prop.slot')} value={layer.slot} mono onCommit={(v) => v && set('slot', v)} />
      )}
      {(layer.type === 'device-frame' || (layer.type === 'image' && layer.slot !== undefined)) && <Capture {...props} slot={layer.slot!} />}
    </fieldset>
  )
}

type SetField = (key: string, value: unknown) => void
type Change = (fn: (l: Layer) => Layer) => void

/** 레이어 종류마다 쓰는 상자 필드만. 사각형·그림의 w·h 는 비우면 출력 끝까지(자동)다. */
function Geometry({ layer, set }: { layer: Layer; set: SetField }) {
  const box = layer as { x?: number; y?: number; w?: number; h?: number }
  const autoXY = layer.type === 'rect' || layer.type === 'image'
  return (
    <div className="grid grid-cols-4 gap-2">
      <NumField label={t('editor.prop.x')} value={box.x} optional={autoXY} onCommit={(v) => set('x', v)} />
      <NumField label={t('editor.prop.y')} value={box.y} optional={autoXY} onCommit={(v) => set('y', v)} />
      {layer.type !== 'device-frame' && <NumField label={t('editor.prop.w')} value={box.w} optional onCommit={(v) => set('w', v)} />}
      {layer.type !== 'text' && (
        <NumField label={t('editor.prop.h')} value={box.h} optional={layer.type !== 'device-frame'} onCommit={(v) => set('h', v)} />
      )}
    </div>
  )
}

function TextProps(props: {
  editor: Editor
  layer: TextLayer
  change: Change
  set: SetField
  focus: FocusTarget | null
  onFocused: () => void
}) {
  const { editor, layer, set, focus, onFocused } = props
  const { config, combo } = editor.state
  const fonts = useQuery({ queryKey: queryKeys.fonts, queryFn: () => request<FontInfo[]>('GET', '/fonts') })
  const names = [...new Set((fonts.data ?? []).map((f) => f.name))]
  const value = comboVars(config, combo)[layer.var]
  const profile = config.profiles[combo.profile]
  const shot = profile?.shots?.find((s) => s.id === combo.shot)
  const own = shot?.vars?.[layer.var] !== undefined
  // 이 장이 프로필의 공유 값을 쓰고 있으면, 같은 값을 쓰는 다른 장을 보인다.
  const sharing =
    shot && !own && profile?.vars?.[layer.var] !== undefined
      ? profile.shots!.filter((s) => s.id !== shot.id && s.vars?.[layer.var] === undefined).map((s) => s.id)
      : []
  const textRef = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (focus !== 'text') return
    textRef.current?.focus()
    onFocused()
  }, [focus, onFocused])

  function commitText(next: string, session: string) {
    if (!combo.profile || next === (value ?? '')) return
    editor.apply(
      (s) => ({
        ...s,
        config: setTextValue(s.config, {
          profile: combo.profile,
          ...(combo.shot !== undefined ? { shot: combo.shot } : {}),
          locale: combo.locale,
          var: layer.var,
          value: next,
        }),
      }),
      t('editor.textLabel'),
      session,
    )
  }

  const where = combo.shot ? `${combo.profile} · ${combo.shot}` : combo.profile
  const font = layer.font
  return (
    <>
      <TextArea
        key={`${combo.profile}/${combo.shot ?? ''}/${combo.locale}`}
        inputRef={textRef}
        label={t('editor.prop.text')}
        value={value ?? ''}
        disabled={!combo.profile}
        onChange={commitText}
      />
      <div className="-mt-2 flex flex-col gap-1 text-xs text-muted">
        {value === undefined && <span className="text-wait">{t('editor.prop.textMissing')}</span>}
        {combo.profile && <span>{t('editor.prop.textWhere', { where, locale: combo.locale })}</span>}
        {sharing.length > 0 && (
          <>
            <span>{t('editor.prop.textShared', { shots: sharing.join(', ') })}</span>
            <span>{t('editor.prop.textSharedHint')}</span>
          </>
        )}
        {own && <span>{t('editor.prop.textOwn')}</span>}
      </div>
      <TextField label={t('editor.prop.var')} value={layer.var} mono onCommit={(v) => v && set('var', v)} />
      <Select
        label={t('editor.prop.font')}
        value={typeof font === 'string' ? font : ''}
        onChange={(v) => v && set('font', v)}
        options={[
          ...(typeof font === 'string'
            ? names.includes(font)
              ? []
              : [{ value: font, text: font }]
            : [{ value: '', text: t('editor.prop.fontKeep', { fonts: Array.isArray(font) ? font.join(' → ') : JSON.stringify(font) }) }]),
          ...names.map((n) => ({ value: n, text: n })),
        ]}
      />
      {typeof font === 'object' && !Array.isArray(font) && <p className="-mt-2 m-0 text-xs text-muted">{t('editor.prop.fontByLocale')}</p>}
      <div className="grid grid-cols-2 gap-2">
        <NumField label={t('editor.prop.size')} value={layer.size} onCommit={(v) => v !== undefined && v > 0 && set('size', v)} />
        <Select
          label={t('editor.prop.weight')}
          value={layer.weight === undefined ? '' : String(layer.weight)}
          onChange={(v) => set('weight', v ? Number(v) : undefined)}
          options={[{ value: '', text: t('editor.prop.default') }, ...WEIGHTS.map((w) => ({ value: String(w), text: String(w) }))]}
        />
        <TextField label={t('editor.prop.color')} value={layer.color ?? ''} mono onCommit={(v) => set('color', v || undefined)} />
        <Select
          label={t('editor.prop.align')}
          value={layer.align ?? ''}
          onChange={(v) => set('align', v || undefined)}
          options={[
            { value: '', text: t('editor.prop.default') },
            { value: 'left', text: t('editor.align.left') },
            { value: 'center', text: t('editor.align.center') },
            { value: 'right', text: t('editor.align.right') },
          ]}
        />
        <NumField
          label={t('editor.prop.lineHeight')}
          value={layer.lineHeight}
          optional
          onCommit={(v) => set('lineHeight', v !== undefined && v > 0 ? v : undefined)}
        />
        <NumField
          label={t('editor.prop.maxLines')}
          value={layer.maxLines}
          optional
          onCommit={(v) => set('maxLines', v !== undefined && v >= 1 ? Math.round(v) : undefined)}
        />
      </div>
    </>
  )
}

const round2 = (n: number) => Math.round(n * 100) / 100

function RectProps({ layer, change, set }: { layer: RectLayer; change: Change; set: SetField }) {
  const fill = layer.fill
  const setFill = (next: RectLayer['fill']) => change((l) => ({ ...(l as RectLayer), fill: next }))
  const setGradient = (fn: (g: LinearGradient) => LinearGradient) =>
    change((l) => {
      const f = (l as RectLayer).fill
      return typeof f === 'string' ? l : { ...(l as RectLayer), fill: fn(f) }
    })
  const setStop = (i: number, patch: Partial<LinearGradient['stops'][number]>) =>
    setGradient((g) => ({ ...g, stops: g.stops.map((s, k) => (k === i ? { ...s, ...patch } : s)) }))
  return (
    <>
      <Select
        label={t('editor.prop.fill')}
        value={typeof fill === 'string' ? 'solid' : 'linear'}
        onChange={(v) => {
          if (v === 'linear' && typeof fill === 'string') {
            setFill({
              type: 'linear',
              angle: 180,
              stops: [
                { offset: 0, color: fill },
                { offset: 1, color: '#FFFFFF' },
              ],
            })
          } else if (v === 'solid' && typeof fill !== 'string') setFill(fill.stops[0]?.color ?? '#000000')
        }}
        options={[
          { value: 'solid', text: t('editor.fill.solid') },
          { value: 'linear', text: t('editor.fill.linear') },
        ]}
      />
      {typeof fill === 'string' ? (
        <TextField label={t('editor.prop.color')} value={fill} mono onCommit={(v) => v && setFill(v)} />
      ) : (
        <>
          <NumField
            label={t('editor.prop.angle')}
            value={fill.angle}
            onCommit={(v) => v !== undefined && setGradient((g) => ({ ...g, angle: v }))}
          />
          {fill.stops.map((stop, i) => (
            <div key={i} className="grid grid-cols-[1fr_1.4fr_auto] items-end gap-2">
              <NumField
                label={t('editor.prop.stopOffset', { n: i + 1 })}
                value={stop.offset}
                onCommit={(v) => v !== undefined && setStop(i, { offset: round2(Math.min(1, Math.max(0, v))) })}
              />
              <TextField
                label={t('editor.prop.stopColor', { n: i + 1 })}
                value={stop.color}
                mono
                onCommit={(v) => v && setStop(i, { color: v })}
              />
              <button
                type="button"
                className="btn min-h-[36px] px-2.5"
                aria-label={t('editor.prop.removeStop', { n: i + 1 })}
                disabled={fill.stops.length <= 2}
                onClick={() => setGradient((g) => ({ ...g, stops: g.stops.filter((_, k) => k !== i) }))}
              >
                −
              </button>
            </div>
          ))}
          <button
            type="button"
            className="btn self-start"
            onClick={() =>
              setGradient((g) => {
                // 마지막 두 멈춤점 사이 가운데에 마지막 색으로 더한다.
                const last = g.stops[g.stops.length - 1]!
                const prev = g.stops[g.stops.length - 2]!
                const stops = [...g.stops]
                stops.splice(stops.length - 1, 0, { offset: round2((prev.offset + last.offset) / 2), color: last.color })
                return { ...g, stops }
              })
            }
          >
            {t('editor.prop.addStop')}
          </button>
        </>
      )}
      <NumField label={t('editor.prop.radius')} value={layer.radius} optional onCommit={(v) => set('radius', v)} />
    </>
  )
}

function ImageProps(props: {
  project: string
  editor: { state: { template: TemplateDoc } }
  layer: ImageLayer
  change: Change
  set: SetField
  uploadAsset: (file: File) => Promise<string | null>
}) {
  const { project, layer, change, set, uploadAsset, editor } = props
  const assets = useQuery({
    queryKey: queryKeys.assets(project),
    queryFn: () => request<AssetInfo[]>('GET', `/projects/${seg(project)}/assets`),
  })
  // 자산으로 바꾸려면 자산을 골라야 해서, 고르기 전까지는 보기만 자산 쪽으로 둔다.
  const [mode, setMode] = useState<'slot' | 'asset'>(layer.asset !== undefined ? 'asset' : 'slot')
  const toSlot = () =>
    change((l) => {
      const { asset: _, ...rest } = l as ImageLayer
      return { ...rest, slot: freeSlotName(editor.state.template) } as Layer
    })
  const toAsset = (hash: string) =>
    change((l) => {
      const { slot: _, ...rest } = l as ImageLayer
      return { ...rest, asset: hash } as Layer
    })
  const shown = layer.asset !== undefined ? 'asset' : mode
  return (
    <>
      <Select
        label={t('editor.prop.source')}
        value={shown}
        onChange={(v) => {
          setMode(v as 'slot' | 'asset')
          if (v === 'slot' && layer.asset !== undefined) toSlot()
        }}
        options={[
          { value: 'slot', text: t('editor.source.slot') },
          { value: 'asset', text: t('editor.source.asset') },
        ]}
      />
      {shown === 'slot' ? (
        <TextField label={t('editor.prop.slot')} value={layer.slot ?? ''} mono onCommit={(v) => v && set('slot', v)} />
      ) : (
        <>
          <Select
            label={t('editor.prop.asset')}
            value={layer.asset ?? ''}
            onChange={(v) => v && toAsset(v)}
            options={[
              ...(layer.asset === undefined ? [{ value: '', text: t('editor.prop.assetNone') }] : []),
              ...(layer.asset !== undefined && !assets.data?.some((a) => a.hash === layer.asset)
                ? [{ value: layer.asset, text: layer.asset.slice(0, 12) }]
                : []),
              ...(assets.data ?? []).map((a) => ({ value: a.hash, text: `${a.hash.slice(0, 12)} · ${a.contentType}` })),
            ]}
          />
          <FileField
            label={t('editor.prop.assetUpload')}
            onFile={async (file) => {
              const hash = await uploadAsset(file)
              if (hash) toAsset(hash)
            }}
          />
        </>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Select
          label={t('editor.prop.fit')}
          value={layer.fit ?? 'cover'}
          onChange={(v) => set('fit', v)}
          options={[
            { value: 'cover', text: t('editor.fit.cover') },
            { value: 'contain', text: t('editor.fit.contain') },
          ]}
        />
        <NumField label={t('editor.prop.radius')} value={layer.radius} optional onCommit={(v) => set('radius', v)} />
      </div>
    </>
  )
}

/**
 * 「이 장의 캡처 올리기」. 장이 있는 프로필은 그 장 전용 원본 이름(setShotSource — 없으면 `<slot>-<shotId>` 매핑을 설정에 더한다,
 * 저장에 함께 간다)으로, 없는 프로필은 프로필의 매핑대로 고른 언어 판을 올린다. 올리기는 저장을 기다리지 않는다.
 */
function Capture(props: { project: string; editor: Editor; slot: string; focus: FocusTarget | null; onFocused: () => void }) {
  const { project, editor, slot, focus, onFocused } = props
  const { config, combo } = editor.state
  const queryClient = useQueryClient()
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (focus !== 'capture') return
    inputRef.current?.focus()
    onFocused()
  }, [focus, onFocused])

  const profile = config.profiles[combo.profile]
  if (!profile) return null
  const withShot = profile.shots !== undefined && combo.shot !== undefined
  const source = withShot
    ? setShotSource(config, { profile: combo.profile, shot: combo.shot!, slot }).sourceName
    : sourceRef(slot, profile.sources ?? {})

  async function upload(file: File) {
    setBusy(true)
    setStatus(null)
    try {
      await request('PUT', `/projects/${seg(project)}/sources/${seg(source)}?locale=${seg(combo.locale)}`, { bytes: file })
      if (withShot) {
        editor.apply(
          (s) => ({ ...s, config: setShotSource(s.config, { profile: combo.profile, shot: combo.shot!, slot }).config }),
          t('editor.captureLabel'),
        )
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.sources(project) })
      setStatus({ ok: true, text: t('editor.prop.captureDone', { source, locale: combo.locale }) })
    } catch (err) {
      setStatus({
        ok: false,
        text: t('editor.uploadFailed', { message: err instanceof ApiRequestError ? err.message : t('error.network') }),
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-1.5 border-t border-divider pt-3">
      <FileField
        label={t(withShot ? 'editor.prop.captureShot' : 'editor.prop.captureProfile')}
        inputRef={inputRef}
        disabled={busy}
        onFile={upload}
      />
      <p className="m-0 text-xs text-muted">{t('editor.prop.captureHint', { source, locale: combo.locale })}</p>
      {busy && <p className="m-0 text-xs text-muted">{t('editor.uploading')}</p>}
      {status && <p className={`m-0 text-xs ${status.ok ? 'text-muted' : 'text-danger'}`}>{status.text}</p>}
    </div>
  )
}

function Labeled({ label, id, children }: { label: string; id: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-xs text-soft">
        {label}
      </label>
      {children}
    </div>
  )
}

/** 숫자 입력. Enter·포커스를 떠날 때(또는 저장 등이 flush 할 때) 반영하고 Escape 는 되돌린다. optional 이면 비워서 필드를 지운다. */
function NumField(props: { label: string; value: number | undefined; optional?: boolean; onCommit: (v: number | undefined) => void }) {
  const { label, value, optional, onCommit } = props
  const id = useId()
  const [draft, setDraft] = useState<string | null>(null)
  const shown = draft ?? (value === undefined ? '' : String(value))
  function commit() {
    if (draft === null) return
    const text = draft.trim()
    setDraft(null)
    if (text === '') {
      if (optional) onCommit(undefined)
      return
    }
    const n = Number(text)
    if (Number.isFinite(n)) onCommit(n)
  }
  usePendingEdit(draft !== null, commit)
  return (
    <Labeled label={label} id={id}>
      <input
        id={id}
        inputMode="decimal"
        className="field px-2 py-1.5 font-mono"
        value={shown}
        placeholder={optional ? t('editor.prop.auto') : undefined}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit()
          else if (e.key === 'Escape') setDraft(null)
        }}
      />
    </Labeled>
  )
}

function TextField(props: { label: string; value: string; mono?: boolean; onCommit: (v: string) => void }) {
  const { label, value, mono, onCommit } = props
  const id = useId()
  const [draft, setDraft] = useState<string | null>(null)
  function commit() {
    if (draft === null) return
    setDraft(null)
    if (draft.trim() !== value) onCommit(draft.trim())
  }
  usePendingEdit(draft !== null, commit)
  return (
    <Labeled label={label} id={id}>
      <input
        id={id}
        className={`field px-2 py-1.5 ${mono ? 'font-mono' : ''}`}
        value={draft ?? value}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit()
          else if (e.key === 'Escape') setDraft(null)
        }}
      />
    </Labeled>
  )
}

/**
 * 입력하는 대로 반영한다 — 칸을 떠나야 반영되면 입력 직후 누른 저장이 저장할 것 없이 끝나고 미리보기도 멈춰 있다.
 * 한 번 포커스한 동안의 입력은 같은 session 으로 보내 되돌리기 한 단계가 된다.
 */
function TextArea(props: {
  label: string
  value: string
  disabled?: boolean
  inputRef: Ref<HTMLTextAreaElement>
  onChange: (v: string, session: string) => void
}) {
  const { label, value, disabled, inputRef, onChange } = props
  const id = useId()
  const sessions = useRef(0)
  return (
    <Labeled label={label} id={id}>
      <textarea
        id={id}
        ref={inputRef}
        rows={3}
        disabled={disabled}
        className="field resize-y px-2 py-1.5"
        value={value}
        onFocus={() => {
          sessions.current += 1
        }}
        onChange={(e) => onChange(e.target.value, `${id}:${sessions.current}`)}
      />
    </Labeled>
  )
}

function Select(props: { label: string; value: string; options: { value: string; text: string }[]; onChange: (v: string) => void }) {
  const { label, value, options, onChange } = props
  const id = useId()
  return (
    <Labeled label={label} id={id}>
      <select id={id} className="field px-2 py-1.5" value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.text}
          </option>
        ))}
      </select>
    </Labeled>
  )
}

function FileField(props: {
  label: string
  disabled?: boolean
  inputRef?: Ref<HTMLInputElement>
  onFile: (file: File) => void | Promise<void>
}) {
  const { label, disabled, inputRef, onFile } = props
  const id = useId()
  return (
    <Labeled label={label} id={id}>
      <input
        id={id}
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/svg+xml"
        disabled={disabled}
        className="text-xs text-soft"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void onFile(file)
        }}
      />
    </Labeled>
  )
}
