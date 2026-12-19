const dateTime = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short' })

/** ISO 시각을 화면용으로. 읽지 못하는 값은 그대로 보인다. */
export function formatTime(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : dateTime.format(d)
}

/** 64자 해시를 `3f9a…c21` 처럼 줄인다. */
export function shortHash(hash: string): string {
  return hash.length > 10 ? `${hash.slice(0, 4)}…${hash.slice(-3)}` : hash
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MiB`
}

/** `image/svg+xml` → `SVG` */
export function typeLabel(contentType: string): string {
  const sub = contentType.split('/')[1] ?? contentType
  return sub.split('+')[0]!.toUpperCase()
}

/** 복제본의 기본 이름: `<이름>-copy`, 이미 있으면 `-copy-2`, `-copy-3` … */
export function copyName(name: string, taken: readonly string[]): string {
  const first = `${name}-copy`
  let next = first
  for (let n = 2; taken.includes(next); n++) next = `${first}-${n}`
  return next
}
