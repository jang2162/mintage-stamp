import { Alert, Card, CardBody, CodeBlock } from '@develma/ui'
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
 * 부모는 같은 글자로 저장·폼 전환을 막는다. 코드를 고치는 칸이라 ui 의 Textarea 대신 앱이 고정폭으로 그린다.
 */
export function JsonEditor({ text, onChange }: { text: string; onChange: (text: string) => void }) {
  const id = useId()
  const parsed = parseJson(text)
  return (
    <Card className="min-w-0 flex-[4_1_560px] max-sm:basis-full">
      <CardBody className="flex flex-col gap-3">
        <label htmlFor={id} className="font-medium">
          {t('config.json')}
        </label>
        <p id={`${id}-hint`} className="m-0 text-sub text-ui-muted">
          {t('config.jsonHint')}
        </p>
        <textarea
          id={id}
          aria-describedby={parsed.ok ? `${id}-hint` : `${id}-error`}
          aria-invalid={parsed.ok ? undefined : true}
          value={text}
          spellCheck={false}
          onChange={(e) => onChange(e.target.value)}
          className="min-h-[480px] w-full resize-y rounded-ui border border-ui-control bg-ui-sunken p-3 font-mono text-sub leading-relaxed aria-invalid:border-ui-danger-text"
        />
        {!parsed.ok && (
          <Alert id={`${id}-error`} color="danger" live="assertive">
            {t('config.jsonInvalid', { message: parsed.message })}
          </Alert>
        )}
      </CardBody>
    </Card>
  )
}

/** 읽기 전용 JSON 한 칸. 412 뒤 서버 판과 내 문서를 나란히 볼 때 쓴다. */
export function JsonPane({ label, doc }: { label: string; doc: unknown }) {
  const id = useId()
  return (
    <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-1.5">
      <span id={id} className="font-medium">
        {label}
      </span>
      {/* 스크롤되는 영역이라 키보드로도 닿게 한다. */}
      <CodeBlock aria-labelledby={id} tabIndex={0} className="max-h-[360px]">
        {formatJson(doc)}
      </CodeBlock>
    </div>
  )
}
