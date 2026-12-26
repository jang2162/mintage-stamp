import { Button, Heading, Icon, SystemIcon, TextInput, ToggleButton } from '@develma/ui'
import type { Layer } from '@mintage/core/light'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'

import { FileButton, IMAGE_TYPES } from '../components/FileButton.tsx'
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

function LayerIcon({ type }: { type: Layer['type'] }) {
  return (
    <Icon size="control">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        {ICONS[type]}
      </svg>
    </Icon>
  )
}

const toggle = (list: number[], i: number) => (list.includes(i) ? list.filter((x) => x !== i) : [...list, i])

/**
 * 레이어 목록. 위가 앞이라 문서 순서를 뒤집어 보인다. 끌어서 순서를 바꾸고, 키보드로는 앞으로/뒤로 버튼을 쓴다.
 * 잠긴 레이어도 여기서는 고를 수 있다(캔버스에서는 못 고른다).
 */
export function LayersPanel(props: {
  editor: Editor
  readOnly: boolean
  /** 새 레이어를 놓을 문서 크기. */
  doc: Size
  /** 새 글자 레이어의 글꼴. */
  font: string
  /** 「이미지 → 파일 업로드」 로 고른 파일. 편집기가 올리고 레이어를 더한다. */
  onAssetFile: (file: File) => void
}) {
  const { editor, readOnly, doc, font, onAssetFile } = props
  const { template, selection } = editor.state
  const layers = template.layers
  const order = layers.map((layer, i) => ({ layer, i })).reverse()
  const single = selection.length === 1 && layers[selection[0]!] ? selection[0]! : null
  const [renaming, setRenaming] = useState<number | null>(null)
  // 키보드로 이름 칸을 닫으면 칸이 사라져 초점이 문서로 떨어진다. 이 줄로 돌려준다.
  const rows = useRef(new Map<number, HTMLButtonElement>())
  const returnTo = useRef<number | null>(null)
  useLayoutEffect(() => {
    if (renaming !== null || returnTo.current === null) return
    rows.current.get(returnTo.current)?.focus()
    returnTo.current = null
  }, [renaming])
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
      className="flex min-w-0 flex-[1_1_220px] flex-col gap-1 bg-ui-sunken px-2.5 py-3.5 md:max-w-[260px] md:border-r md:border-ui-border editor-mid:col-start-1"
    >
      <div className="flex items-center justify-between px-1.5 pb-2">
        <Heading level={2} size="title">
          {t('editor.layers')}
        </Heading>
        <span className="text-sub text-ui-muted">{t('editor.frontFirst')}</span>
      </div>
      {layers.length === 0 && <p className="m-0 px-1.5 text-ui-muted">{t('editor.noLayers')}</p>}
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
            className={dropAt === i ? 'shadow-[0_-2px_0_var(--ui-focus)]' : ''}
          >
            {renaming === i ? (
              <RenameField
                initial={layer.name ?? ''}
                onDone={(name, byKey) => {
                  if (byKey) returnTo.current = i
                  setRenaming(null)
                  if (name !== null) {
                    editor.apply((s) => updateLayer(s, i, (l) => withField(l, 'name', name || undefined)), t('editor.renameLabel'))
                  }
                }}
              />
            ) : (
              <button
                ref={(el) => {
                  if (el) rows.current.set(i, el)
                  else rows.current.delete(i)
                }}
                type="button"
                aria-pressed={selection.includes(i)}
                onClick={(e) => select(e.shiftKey ? toggle(selection, i) : [i])}
                className="flex min-h-10 w-full cursor-pointer items-center gap-2 rounded-ui-sm px-3 text-left hover:bg-ui-hover aria-pressed:bg-ui-accent-soft aria-pressed:text-ui-accent-text"
              >
                <LayerIcon type={layer.type} />
                <span className="min-w-0 flex-1 truncate">{layerLabel(layer)}</span>
                {layer.locked && (
                  <span title={t('editor.lockedMark')} className="text-ui-muted">
                    <SystemIcon name="lock" size="control-sm" />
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
              <Button size="sm" color="neutral" disabled={single >= layers.length - 1} onClick={() => reorder(single, single + 1)}>
                {t('editor.forward')}
              </Button>
              <Button size="sm" color="neutral" disabled={single <= 0} onClick={() => reorder(single, single - 1)}>
                {t('editor.backward')}
              </Button>
              <Button size="sm" color="neutral" onClick={() => setRenaming(single)}>
                {t('editor.rename')}
              </Button>
              <ToggleButton
                size="sm"
                isSelected={layers[single]!.locked === true}
                onChange={(locked) =>
                  editor.apply(
                    (s) => updateLayer(s, single, (l) => withField(l, 'locked', locked ? true : undefined)),
                    t('editor.lockLabel'),
                  )
                }
              >
                {t('editor.lock')}
              </ToggleButton>
            </>
          )}
          <Button size="sm" color="neutral" onClick={() => editor.apply((s) => duplicateLayers(s, s.selection), t('editor.duplicate'))}>
            {t('editor.duplicateLayer')}
          </Button>
          <Button size="sm" color="danger" onClick={() => editor.apply((s) => deleteLayers(s, s.selection), t('editor.deleteLabel'))}>
            {t('editor.deleteSelected')}
          </Button>
        </div>
      )}

      {!readOnly && (
        <div role="group" aria-label={t('editor.addLayers')} className="mt-3 grid grid-cols-2 gap-1.5">
          <Button size="sm" color="neutral" startIcon={<SystemIcon name="plus" />} onClick={() => add('text')}>
            {t('editor.addText')}
          </Button>
          <Button
            size="sm"
            color="neutral"
            startIcon={<SystemIcon name="plus" />}
            aria-expanded={imageMenu}
            onClick={() => setImageMenu((o) => !o)}
          >
            {t('editor.addImage')}
          </Button>
          <Button size="sm" color="neutral" startIcon={<SystemIcon name="plus" />} onClick={() => add('rect')}>
            {t('editor.addRect')}
          </Button>
          <Button size="sm" color="neutral" startIcon={<SystemIcon name="plus" />} onClick={() => add('device-frame')}>
            {t('editor.addDevice')}
          </Button>
          {imageMenu && (
            <div className="col-span-2 flex flex-col gap-1.5 rounded-ui border border-ui-border p-1.5">
              <Button size="sm" color="neutral" onClick={() => add('image-slot')}>
                {t('editor.addSlotImage')}
              </Button>
              <FileButton
                size="sm"
                label={t('editor.addAssetImage')}
                accept={IMAGE_TYPES}
                onFile={(file) => {
                  setImageMenu(false)
                  onAssetFile(file)
                }}
              />
            </div>
          )}
        </div>
      )}
    </section>
  )
}

/** 레이어 이름 입력. Enter·포커스를 떠나면 확정, Escape 는 취소(null). 키로 끝냈으면 byKey 다. */
function RenameField({ initial, onDone }: { initial: string; onDone: (name: string | null, byKey: boolean) => void }) {
  const [value, setValue] = useState(initial)
  const done = useRef(false)
  const finish = (name: string | null, byKey = false) => {
    if (done.current) return
    done.current = true
    onDone(name, byKey)
  }
  usePendingEdit(value.trim() !== initial.trim(), () => finish(value.trim()))
  return (
    <TextInput
      size="sm"
      aria-label={t('editor.layerName')}
      className="w-full"
      // 이름 바꾸기 버튼을 누르면 바로 입력한다.
      // oxlint-disable-next-line jsx-a11y/no-autofocus
      autoFocus
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => finish(value.trim())}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          // 막지 않으면 초점이 옮겨 간 줄을 이 Enter 가 누른다.
          e.preventDefault()
          finish(value.trim(), true)
        } else if (e.key === 'Escape') finish(null, true)
      }}
    />
  )
}
