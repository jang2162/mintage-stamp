import { t } from './strings.ts'

const dateTime = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short' })

/** ISO 시각을 화면용으로. 읽지 못하는 값은 그대로 보인다. */
export function formatTime(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : dateTime.format(d)
}

const clock = new Intl.DateTimeFormat('ko-KR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const monthDay = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric' })

const midnight = (d: Date): number => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
/** 오늘이 0, 어제가 1. 하루가 23시간이거나 25시간인 날이 있어 반올림한다. */
const daysAgo = (d: Date, now: Date): number => Math.round((midnight(now) - midnight(d)) / 86_400_000)

/** `2027-04-01`. 보는 사람의 시간대로 센다. */
export function formatDate(iso: string): string {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** `4월 1일` */
export const formatMonthDay = (iso: string): string => monthDay.format(new Date(iso))

export const isToday = (iso: string, now: Date = new Date()): boolean => daysAgo(new Date(iso), now) === 0

/** 언제였는지: `오늘 09:12`, `어제 18:40`, 그보다 앞이면 날짜만. */
export function formatWhen(iso: string, now: Date = new Date()): string {
  const d = new Date(iso)
  const days = daysAgo(d, now)
  if (days !== 0 && days !== 1) return formatDate(iso)
  return t(days === 0 ? 'when.today' : 'when.yesterday', { time: clock.format(d) })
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
