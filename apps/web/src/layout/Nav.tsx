import { NavLink, useMatch } from 'react-router'

import { t, type StringKey } from '../strings.ts'
import { Logo } from './Logo.tsx'

const GLOBAL: { to: string; label: StringKey }[] = [
  { to: '/', label: 'nav.projects' },
  { to: '/presets', label: 'nav.presets' },
  { to: '/tokens', label: 'nav.tokens' },
]

// 개요는 프로젝트 경로 그 자체라 end 로 맞춰야 하위 화면에서 함께 켜지지 않는다.
const PROJECT: { sub: string; label: StringKey }[] = [
  { sub: '', label: 'nav.overview' },
  { sub: '/sources', label: 'nav.sources' },
  { sub: '/config', label: 'nav.config' },
  { sub: '/outputs', label: 'nav.outputs' },
  { sub: '/templates', label: 'nav.templates' },
  { sub: '/connect', label: 'nav.connect' },
]

/** 왼쪽 내비게이션. 프로젝트 안에서는 그 프로젝트의 여섯 화면을 덧붙인다. 지금 화면은 aria-current 로 표시한다. */
export function Nav({ onLogout }: { onLogout: () => void }) {
  // Nav 는 하위 라우트보다 위에 있어 useParams 로는 :p 를 못 본다.
  const match = useMatch('/p/:p/*')
  const project = match?.params.p
  return (
    <nav
      aria-label={t('nav.label')}
      className="box-border flex w-full flex-col gap-1 border-b border-divider px-3.5 py-5 md:min-h-screen md:w-[260px] md:shrink-0 md:border-r md:border-b-0"
    >
      <div className="px-3 pt-1 pb-5">
        <Logo size="sm" />
      </div>
      {GLOBAL.map((item) => (
        <NavLink key={item.to} to={item.to} end className="nav-link">
          {t(item.label)}
        </NavLink>
      ))}
      {project !== undefined && (
        <>
          <div className="truncate px-3 pt-5 pb-1.5 font-mono text-xs text-muted">{project}</div>
          {PROJECT.map((item) => (
            <NavLink key={item.sub} to={`/p/${encodeURIComponent(project)}${item.sub}`} end className="nav-link">
              {t(item.label)}
            </NavLink>
          ))}
        </>
      )}
      <button type="button" onClick={onLogout} className="nav-link mt-4 cursor-pointer border-0 bg-transparent text-left font-[inherit]">
        {t('nav.logout')}
      </button>
    </nav>
  )
}
