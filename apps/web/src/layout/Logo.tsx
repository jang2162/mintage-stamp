import { t } from '../strings.ts'

/** 시안의 로고: 초록 원 안의 체크와 mono 이름. */
export function Logo({ size }: { size: 'sm' | 'lg' }) {
  const px = size === 'lg' ? 30 : 26
  return (
    <div className="flex items-center gap-2.5">
      <svg width={px} height={px} viewBox="0 0 24 24" fill="none" stroke="#22C55E" strokeWidth="2" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M8 12l3 3 5-6" />
      </svg>
      <span className={`font-mono font-semibold ${size === 'lg' ? 'text-lg' : 'text-[15px]'}`}>{t('app.name')}</span>
    </div>
  )
}
