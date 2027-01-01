import { CopyField, Field } from '@develma/ui'

type Props = {
  label: string
  command: string
  /** 위의 글이 무슨 명령인지 이미 말하면 끈다. 그래도 낭독기는 이름을 읽는다. */
  showLabel?: boolean
}

/** 서버에서 실행할 명령과 복사 단추. 단추가 가장 긴 글의 폭을 잡으므로, 명령이 덜 가려지게 ui 의 짧은 기본 글을 쓴다. */
export function CommandField({ label, command, showLabel = false }: Props) {
  if (!showLabel) return <CopyField aria-label={label} value={command} className="w-full" />
  return (
    <Field label={label}>
      <CopyField value={command} className="w-full" />
    </Field>
  )
}
