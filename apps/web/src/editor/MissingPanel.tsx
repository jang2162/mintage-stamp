import { Link, List, ListItem } from '@develma/ui'
import type { MissingCombo } from '@mintage/core/light'

import { Panel } from '../components/Panel.tsx'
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
    <Panel
      label={t('editor.missing')}
      title={
        <>
          {t('editor.missing')} <span className="font-normal text-ui-muted">({items.length})</span>
        </>
      }
      bodyClassName="flex flex-col gap-3"
    >
      {items.length === 0 ? (
        <p className="m-0 text-ui-muted">{t('editor.missingNone')}</p>
      ) : (
        <>
          <p className="m-0 text-ui-muted">{t('editor.missingHint')}</p>
          <List wrap flush>
            {items.map((m) => {
              const unseen = m.vars.filter((v) => !layerVars.includes(v))
              return (
                <ListItem
                  key={comboName(m)}
                  title={<span className="font-mono">{comboName(m)}</span>}
                  onClick={() => onPick(m)}
                  action={
                    unseen.length > 0 && (
                      <Link size="sm" href={`/p/${seg(project)}/config`}>
                        {t('editor.missingConfig', { names: unseen.join(', ') })}
                      </Link>
                    )
                  }
                >
                  <span className="flex flex-wrap gap-x-3 text-ui-warn-text">
                    {m.vars.length > 0 && <span>{t('editor.missingVars', { names: m.vars.join(', ') })}</span>}
                    {m.slots.length > 0 && <span>{t('editor.missingSlots', { names: m.slots.join(', ') })}</span>}
                  </span>
                </ListItem>
              )
            })}
          </List>
        </>
      )}
    </Panel>
  )
}
