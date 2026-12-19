import { t } from '../strings.ts'

/** 도장 마크와 mono 이름. 이름이 글자로 있어 마크는 장식이다. 마크 도형은 24px 이상용이라 더 작게 쓰지 않는다. */
export function Logo({ size }: { size: 'sm' | 'lg' }) {
  const px = size === 'lg' ? 30 : 26
  return (
    <div className="flex items-center gap-2.5">
      <svg width={px} height={px} viewBox="0 0 64 64" className="shrink-0 text-brand" aria-hidden="true">
        <circle cx="32" cy="11" r="7" fill="currentColor" />
        <rect x="27" y="16" width="10" height="10" fill="currentColor" />
        <rect x="10" y="25" width="44" height="13" rx="4" fill="currentColor" />
        <path d="M13 57V46l19 7 19-7v11" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className={`font-mono font-semibold ${size === 'lg' ? 'text-lg' : 'text-[15px]'}`}>{t('app.name')}</span>
    </div>
  )
}
