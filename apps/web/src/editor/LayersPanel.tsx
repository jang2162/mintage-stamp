import type { Layer } from '@mintage/core/light'
import { useRef, useState, type ReactNode } from 'react'

import { t } from '../strings.ts'
import {
  addLayer,
  deleteLayers,
  duplicateLayers,
  layerLabel,
  moveLayer,
  newLayer,
  updateLayer,
  withField,
  type NewLayer,
  type Size,
} from './layers.ts'
import type { Editor } from './state.ts'
import { usePendingEdit } from './pending.ts'

const ICONS: Record<Layer['type'], ReactNode> = {
  rect: <rect x="3" y="3" width="18" height="18" rx="2" />,
  image: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <circle cx="9" cy="10" r="2" />
      <path d="M21 16l-5-5-8 8" />
    </>
  ),
  text: <path d="M5 6h14M12 6v12" />,
  'device-frame': <rect x="7" y="2" width="10" height="20" rx="2" />,
}

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
      className="shrink-0"
    >
      {children}
    </svg>
  )
}

const LOCK_ICON = (
  <>
    <rect x="5" y="11" width="14" height="10" rx="2" />
    <path d="M8 11V7a4 4 0 018 0v4" />
  </>
)

const toggle = (list: number[], i: number) => (list.includes(i) ? list.filter((x) => x !== i) : [...list, i])

/**
 * 레이어 목록. 위가 앞이라 문서 순서를 뒤집어 보인다. 끌어서 순서를 바꾸고, 키보드로는 앞으로/뒤로 버튼을 쓴다.
 * 잠긴 레이어도 여기서는 고를 수 있다(캔버스에서는 못 고른다 — R83).
 */
export function LayersPanel(props: {
  editor: Editor
  readOnly: boolean
  /** 새 레이어를 놓을 문서 크기. */
  doc: Size
  /** 새 글자 레이어의 글꼴. */
  font: string
  /** 「+ 이미지 → 자산 파일」 로 고른 파일. 편집기가 올리고 레이어를 더한다. */
  onAssetFile: (file: File) => void
}) {
  const { editor, readOnly, doc, font, onAssetFile } = props
  const { template, selection } = editor.state
  const layers = template.layers
  const order = layers.map((layer, i) => ({ layer, i })).reverse()
  const single = selection.length === 1 && layers[selection[0]!] ? selection[0]! : null
  const [renaming, setRenaming] = useState<number | null>(null)
  const [imageMenu, setImageMenu] = useState(false)
  const dragging = useRef<number | null>(null)
  const [dropAt, setDropAt] = useState<number | null>(null)

  const select = (next: number[]) => editor.apply((s) => ({ ...s, selection: next }), t('editor.layers'))
  const reorder = (from: number, to: number) => editor.apply((s) => moveLayer(s, from, to), t('editor.reorderLabel'))
  const add = (kind: NewLayer) => {
    setImageMenu(false)
    editor.apply((s) => addLayer(s, newLayer(kind, s.template, doc, font)), t('editor.addLabel'))
  }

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
      <ul aria-label={t('editor.layerOrder')} className="m-0 flex list-none flex-col gap-1 p-0">
        {order.map(({ layer, i }) => (
          <li
            key={i}
            draggable={!readOnly}
            onDragStart={(e) => {
              dragging.current = i
              e.dataTransfer.effectAllowed = 'move'
            }}
            onDragOver={(e) => {
              if (dragging.current === null) return
              e.preventDefault()
              setDropAt(i)
            }}
            onDragLeave={() => setDropAt((at) => (at === i ? null : at))}
            onDrop={(e) => {
              e.preventDefault()
              const from = dragging.current
              dragging.current = null
              setDropAt(null)
              if (from !== null) reorder(from, i)
            }}
            onDragEnd={() => {
              dragging.current = null
              setDropAt(null)
            }}
            className={dropAt === i ? 'rounded-lg shadow-[0_-2px_0_var(--color-accent)]' : ''}
          >
            {renaming === i ? (
              <RenameField
                initial={layer.name ?? ''}
                onDone={(name) => {
                  setRenaming(null)
                  if (name !== null) {
                    editor.apply((s) => updateLayer(s, i, (l) => withField(l, 'name', name || undefined)), t('editor.renameLabel'))
                  }
                }}
              />
            ) : (
              <button
                type="button"
                aria-pressed={selection.includes(i)}
                onClick={(e) => select(e.shiftKey ? toggle(selection, i) : [i])}
                className={`nav-link flex w-full cursor-pointer items-center gap-2.5 border-0 bg-transparent text-left font-[inherit] ${selection.includes(i) ? 'bg-panel text-fg shadow-[inset_0_0_0_1px_var(--color-accent)]' : ''}`}
              >
                <Icon>{ICONS[layer.type]}</Icon>
                <span className="min-w-0 flex-1 truncate">{layerLabel(layer)}</span>
                {layer.locked && (
                  <span title={t('editor.lockedMark')} className="text-muted">
                    <Icon>{LOCK_ICON}</Icon>
                  </span>
                )}
              </button>
            )}
          </li>
        ))}
      </ul>

      {!readOnly && selection.length > 0 && (
        <div role="group" aria-label={t('editor.layerActions')} className="mt-2 flex flex-wrap gap-1.5">
          {single !== null && (
            <>
              <button
                type="button"
                className="btn min-h-[30px] px-2.5"
                disabled={single >= layers.length - 1}
                onClick={() => reorder(single, single + 1)}
              >
                {t('editor.forward')}
              </button>
              <button type="button" className="btn min-h-[30px] px-2.5" disabled={single <= 0} onClick={() => reorder(single, single - 1)}>
                {t('editor.backward')}
              </button>
              <button type="button" className="btn min-h-[30px] px-2.5" onClick={() => setRenaming(single)}>
                {t('editor.rename')}
              </button>
              <button
                type="button"
                className="btn min-h-[30px] px-2.5"
                aria-pressed={layers[single]!.locked === true}
                onClick={() =>
                  editor.apply(
                    (s) => updateLayer(s, single, (l) => withField(l, 'locked', l.locked ? undefined : true)),
                    t('editor.lockLabel'),
                  )
                }
              >
                {t('editor.lock')}
              </button>
            </>
          )}
          <button
            type="button"
            className="btn min-h-[30px] px-2.5"
            onClick={() => editor.apply((s) => duplicateLayers(s, s.selection), t('editor.duplicate'))}
          >
            {t('editor.duplicateLayer')}
          </button>
          <button
            type="button"
            className="btn btn-danger min-h-[30px] px-2.5"
            onClick={() => editor.apply((s) => deleteLayers(s, s.selection), t('editor.deleteLabel'))}
          >
            {t('editor.deleteSelected')}
          </button>
        </div>
      )}

      {!readOnly && (
        <div role="group" aria-label={t('editor.addLayers')} className="mt-3 grid grid-cols-2 gap-1.5">
          <button type="button" className="btn justify-center" onClick={() => add('text')}>
            {t('editor.addText')}
          </button>
          <button type="button" className="btn justify-center" aria-expanded={imageMenu} onClick={() => setImageMenu((o) => !o)}>
            {t('editor.addImage')}
          </button>
          <button type="button" className="btn justify-center" onClick={() => add('rect')}>
            {t('editor.addRect')}
          </button>
          <button type="button" className="btn justify-center" onClick={() => add('device-frame')}>
            {t('editor.addDevice')}
          </button>
          {imageMenu && (
            <div className="col-span-2 flex flex-col gap-1.5 rounded-lg border border-line p-1.5">
              <button type="button" className="btn justify-center" onClick={() => add('image-slot')}>
                {t('editor.addSlotImage')}
              </button>
              <label className="btn cursor-pointer justify-center">
                {t('editor.addAssetImage')}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml"
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    e.target.value = ''
                    setImageMenu(false)
                    if (file) onAssetFile(file)
                  }}
                />
              </label>
            </div>
          )}
        </div>
      )}
    </section>
  )
}

/** 레이어 이름 입력. Enter·포커스를 떠나면 확정, Escape 는 취소(null). */
function RenameField({ initial, onDone }: { initial: string; onDone: (name: string | null) => void }) {
  const [value, setValue] = useState(initial)
  const done = useRef(false)
  const finish = (name: string | null) => {
    if (done.current) return
    done.current = true
    onDone(name)
  }
  usePendingEdit(value.trim() !== initial.trim(), () => finish(value.trim()))
  return (
    <input
      aria-label={t('editor.layerName')}
      className="field w-full py-1.5"
      // 이름 바꾸기 버튼을 누르면 바로 입력한다.
      // oxlint-disable-next-line jsx-a11y/no-autofocus
      autoFocus
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => finish(value.trim())}
      onKeyDown={(e) => {
        if (e.key === 'Enter') finish(value.trim())
        else if (e.key === 'Escape') finish(null)
      }}
    />
  )
}
