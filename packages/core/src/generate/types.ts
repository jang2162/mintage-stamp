/** name 은 레포 기준 전체 경로다(묶음도 outPath 아래로 이어 붙인 경로). */
export type GeneratedFile = { name: string; bytes: Uint8Array; contentType: string }

const CONTENT_TYPES: Record<string, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  webmanifest: 'application/manifest+json',
  html: 'text/html',
}

export function contentTypeOf(name: string): string {
  const ext = /\.([^./]+)$/.exec(name)?.[1]?.toLowerCase() ?? ''
  const type = CONTENT_TYPES[ext]
  if (!type) throw new Error(`알 수 없는 확장자입니다: ${name}`)
  return type
}
