import { Button } from '@develma/ui'
import type { Ref } from 'react'
import { FileTrigger } from 'react-aria-components'

export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']

/**
 * 누르면 파일을 고르는 단추. 끌어다 놓는 자리가 함께 필요하면 ui 의 FileUpload 를 쓴다.
 * TODO(develma-ui): 끌어다 놓는 자리 없이 단추만 있는 파일 고르기가 생기면 지운다. 0.8.0 에는 없다.
 */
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
  return (
    <FileTrigger
      acceptedFileTypes={accept}
      onSelect={(files) => {
        const file = files?.[0]
        if (file) onFile(file)
      }}
    >
      <Button ref={ref} color="neutral" size={size} loading={busy} disabled={disabled} className={className}>
        {label}
      </Button>
    </FileTrigger>
  )
}
