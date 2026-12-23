import { Heading } from '@develma/ui'
import type { TemplateDoc } from '@mintage/core/light'
import { useEffect, useState } from 'react'

import { ApiRequestError, requestBlob } from '../api.ts'
import { seg } from '../queries.ts'
import { t } from '../strings.ts'
import type { Combo } from './state.ts'

/** 마지막 변경에서 이만큼 지나야 서버에 그려 달라고 한다. */
export const PREVIEW_DELAY_MS = 500

export type Missing = { slots: string[]; vars: string[] }

/** `slot:<a>,var:<b>` 를 푼다. 이름은 퍼센트 인코딩돼 있다 — `,`·`:` 가 든 이름도 인코딩돼 와서 모양이 깨지지 않는다. */
export function parseMissing(header: string | null): Missing {
  const missing: Missing = { slots: [], vars: [] }
  if (!header) return missing
  for (const part of header.split(',')) {
    const at = part.indexOf(':')
    if (at < 0) continue
    const kind = part.slice(0, at)
    let name = part.slice(at + 1)
    try {
      name = decodeURIComponent(name)
    } catch {
      // 잘못 인코딩된 이름은 받은 그대로 보인다.
    }
    if (kind === 'slot') missing.slots.push(name)
    else if (kind === 'var') missing.vars.push(name)
  }
  return missing
}

type View =
  | { state: 'idle' }
  | { state: 'loading'; url: string | null; missing: Missing | null }
  | { state: 'done'; url: string; missing: Missing }
  | { state: 'failed'; message: string }

/**
 * 서버 렌더 미리보기. 작업 큐와 같은 렌더러로 저장 안 한 초안을 그린다. 바뀔 때마다 0.5초 기다렸다 부르고,
 * 그 사이 새 변경이 오면 진행 중 요청을 취소한다. 그리는 동안에는 이전 그림을 그대로 둔다.
 */
export function PreviewPane(props: {
  project: string
  template: TemplateDoc
  combo: Combo
  vars: Record<string, string>
  /**
   * 그 조합의 원본 매핑(자리 → 원본 이름, 저장 안 한 초안 기준). 서버는 저장된 매핑 대신 이것으로 원본을 찾는다 —
   * 장의 캡처를 새 이름으로 올리고 아직 저장하지 않았어도 미리보기가 새 캡처를 그린다.
   */
  sources?: Record<string, string>
  /** 좁은 화면에서 캔버스 탭을 보는 동안 숨긴다. */
  narrowHidden?: boolean
}) {
  const { project, template, combo, vars, sources } = props
  const [view, setView] = useState<View>({ state: 'idle' })
  // 문서·조합·문구 중 하나라도 바뀌면 다시 그린다. 값으로 비교해야 같은 내용의 새 객체에 다시 부르지 않는다.
  const payload = combo.profile
    ? JSON.stringify({
        template,
        profile: combo.profile,
        ...(combo.shot !== undefined ? { shot: combo.shot } : {}),
        locale: combo.locale,
        ...(combo.device !== undefined ? { device: combo.device } : {}),
        vars,
        ...(sources && Object.keys(sources).length > 0 ? { sources } : {}),
      })
    : null

  useEffect(() => {
    if (payload === null) return
    const abort = new AbortController()
    const timer = setTimeout(() => {
      setView((v) => ({
        state: 'loading',
        url: v.state === 'done' || v.state === 'loading' ? (v.url ?? null) : null,
        missing: v.state === 'done' ? v.missing : null,
      }))
      requestBlob('POST', `/projects/${seg(project)}/render`, {
        body: JSON.parse(payload) as unknown,
        signal: abort.signal,
      }).then(
        ({ blob, headers }) => {
          if (abort.signal.aborted) return
          setView({ state: 'done', url: URL.createObjectURL(blob), missing: parseMissing(headers.get('x-mintage-missing')) })
        },
        (err: unknown) => {
          if (abort.signal.aborted) return
          setView({ state: 'failed', message: err instanceof ApiRequestError ? err.message : t('error.network') })
        },
      )
    }, PREVIEW_DELAY_MS)
    return () => {
      clearTimeout(timer)
      abort.abort()
    }
  }, [project, payload])

  // 바뀐 그림의 주소는 다음 그림이 오거나 화면을 떠날 때 푼다.
  const url = view.state === 'done' || view.state === 'loading' ? view.url : null
  useEffect(() => {
    if (!url) return
    return () => URL.revokeObjectURL(url)
  }, [url])

  const missing = view.state === 'done' || view.state === 'loading' ? view.missing : null

  return (
    <section
      aria-label={t('editor.preview')}
      className={`flex flex-col gap-2 border-t border-ui-border pt-4 ${props.narrowHidden ? 'max-md:hidden' : ''}`}
    >
      <div className="flex items-center justify-between">
        <Heading level={2} size="title">
          {t('editor.preview')}
        </Heading>
        <span className="text-sub text-ui-muted" aria-live="polite">
          {view.state === 'loading' ? t('editor.previewLoading') : ''}
        </span>
      </div>
      <div className="flex min-h-[160px] items-center justify-center rounded-ui border border-ui-border bg-ui-bg p-2 text-center text-sub text-ui-muted">
        {url ? (
          <img src={url} alt={t('editor.preview')} className="max-h-[480px] max-w-full object-contain" />
        ) : payload === null ? (
          t('editor.previewNoCombo')
        ) : view.state === 'failed' ? null : (
          t('editor.previewWaiting')
        )}
      </div>
      {view.state === 'failed' && (
        <p className="m-0 text-sub text-ui-danger-text" aria-live="polite">
          {t('editor.previewFailed', { message: view.message })}
        </p>
      )}
      {missing && missing.slots.length > 0 && (
        <p className="m-0 text-sub text-ui-warn-text">{t('editor.previewMissingSlots', { names: missing.slots.join(', ') })}</p>
      )}
      {missing && missing.vars.length > 0 && (
        <p className="m-0 text-sub text-ui-warn-text">{t('editor.previewMissingVars', { names: missing.vars.join(', ') })}</p>
      )}
      <p className="m-0 text-sub text-ui-muted">{t('editor.previewHint')}</p>
    </section>
  )
}
