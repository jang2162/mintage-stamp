import { useId } from 'react'

import { t } from '../strings.ts'

/** 글자를 JSON 으로 읽은 결과. 읽지 못하면 이유를 돌려준다. */
export function parseJson(text: string): { ok: true; value: unknown } | { ok: false; message: string } {
  try {
    return { ok: true, value: JSON.parse(text) as unknown }
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) }
  }
}

export function formatJson(doc: unknown): string {
  return JSON.stringify(doc, null, 2)
}

/**
 * 설정 문서 전체를 글자로 고치는 칸. 글자는 부모가 들고 있다 — 읽지 못하는 동안에도 사람이 친 글자를 지우지 않고,
 * 부모는 같은 글자로 저장·폼 전환을 막는다.
 */
export function JsonEditor({ text, onChange }: { text: string; onChange: (text: string) => void }) {
  const id = useId()
  const parsed = parseJson(text)
  return (
    <section className="card box-border flex min-w-0 flex-[4_1_560px] flex-col gap-3 p-5">
      <label htmlFor={id} className="text-[13px] text-soft">
        {t('config.json')}
      </label>
      <p id={`${id}-hint`} className="m-0 text-xs text-muted">
        {t('config.jsonHint')}
      </p>
      <textarea
        id={id}
        aria-describedby={parsed.ok ? `${id}-hint` : `${id}-error`}
        aria-invalid={parsed.ok ? undefined : true}
        value={text}
        spellCheck={false}
        onChange={(e) => onChange(e.target.value)}
        className="field box-border min-h-[480px] w-full resize-y font-mono text-[13px] leading-relaxed"
      />
      {!parsed.ok && (
        <p id={`${id}-error`} role="alert" className="m-0 rounded-lg bg-danger-bg px-3 py-2 text-danger">
          {t('config.jsonInvalid', { message: parsed.message })}
        </p>
      )}
    </section>
  )
}
