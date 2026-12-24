import { Button, FileTrigger } from '@develma/ui'
import type { Ref } from 'react'

export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']

/** 누르면 파일을 고르는 단추. 형식이 다른 파일도 넘긴다 — 받는 쪽이 까닭을 말한다. 끌어다 놓는 자리가 함께 필요하면 ui 의 FileUpload 를 쓴다. */
export function FileButton(props: {
  label: string
  accept: string[]
  size?: 'sm' | 'md'
  busy?: boolean
  disabled?: boolean
  className?: string
  ref?: Ref<HTMLButtonElement>
  onFile: (file: File) => void
}) {
  const { label, accept, size, busy, disabled, className, ref, onFile } = props
  const pick = ([file]: File[]) => {
    if (file) onFile(file)
  }
  return (
    <FileTrigger acceptedFileTypes={accept} onSelect={pick} onReject={pick}>
      <Button ref={ref} color="neutral" size={size} loading={busy} disabled={disabled} className={className}>
        {label}
      </Button>
    </FileTrigger>
  )
}
