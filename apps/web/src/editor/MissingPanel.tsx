import type { MissingCombo } from '@mintage/core/light'

import { Link } from 'react-router'

import { seg } from '../queries.ts'
import { t } from '../strings.ts'

export function comboName(m: MissingCombo): string {
  return [m.profile, m.shot, m.locale, m.device].filter((v) => v !== null).join(' · ')
}

/**
 * 이 템플릿을 쓰는 조합 중 문구·원본이 비어 전개가 실패할 것들(core missingInputs). 항목을 누르면 그 조합으로 옮겨
 * 빈 입력(문구 칸 또는 캡처 올리기)에 포커스한다. 선언만 되고 어떤 레이어도 쓰지 않는 변수는 편집기에 칸이 없으므로
 * 설정 화면으로 보내는 링크를 함께 단다.
 */
export function MissingPanel({
  project,
  items,
  layerVars,
  onPick,
}: {
  project: string
  items: MissingCombo[]
  /** 템플릿 레이어가 쓰는 변수 이름. */
  layerVars: string[]
  onPick: (item: MissingCombo) => void
}) {
  return (
    <section aria-label={t('editor.missing')} className="flex flex-col gap-2 rounded-xl border border-divider bg-[#111827] p-4">
      <h2 className="m-0 text-sm font-semibold">
        {t('editor.missing')} <span className="font-normal text-muted">({items.length})</span>
      </h2>
      {items.length === 0 ? (
        <p className="m-0 text-[13px] text-muted">{t('editor.missingNone')}</p>
      ) : (
        <>
          <p className="m-0 text-[13px] text-muted">{t('editor.missingHint')}</p>
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            {items.map((m) => (
              <li key={`${comboName(m)}`} className="flex flex-wrap items-center gap-x-3">
                <button
                  type="button"
                  className="nav-link flex w-full cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 border-0 bg-transparent text-left font-[inherit]"
                  onClick={() => onPick(m)}
                >
                  <span className="font-mono text-[13px] text-fg">{comboName(m)}</span>
                  {m.vars.length > 0 && <span className="text-xs text-wait">{t('editor.missingVars', { names: m.vars.join(', ') })}</span>}
                  {m.slots.length > 0 && (
                    <span className="text-xs text-wait">{t('editor.missingSlots', { names: m.slots.join(', ') })}</span>
                  )}
                </button>
                {m.vars.some((v) => !layerVars.includes(v)) && (
                  <Link to={`/p/${seg(project)}/config`} className="text-xs">
                    {t('editor.missingConfig', { names: m.vars.filter((v) => !layerVars.includes(v)).join(', ') })}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
