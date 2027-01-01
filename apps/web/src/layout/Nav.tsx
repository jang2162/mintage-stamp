import { Button, Drawer, List, ListItem, Sidebar, SidebarFooter, SidebarHeader, SidebarItem, SidebarNav, SidebarSection } from '@develma/ui'
import { useId } from 'react'
import { useLocation, useMatch } from 'react-router'

import { t, type StringKey } from '../strings.ts'
import { Logo } from './Logo.tsx'

const GLOBAL: { to: string; label: StringKey }[] = [
  { to: '/', label: 'nav.projects' },
  { to: '/presets', label: 'nav.presets' },
  { to: '/tokens', label: 'nav.tokens' },
  { to: '/security', label: 'security.title' },
]

const PROJECT: { sub: string; label: StringKey }[] = [
  { sub: '', label: 'nav.overview' },
  { sub: '/sources', label: 'nav.sources' },
  { sub: '/config', label: 'nav.config' },
  { sub: '/outputs', label: 'nav.outputs' },
  { sub: '/templates', label: 'nav.templates' },
  { sub: '/connect', label: 'nav.connect' },
]

/** 지금 경로에서 보일 메뉴: 언제나 있는 화면과, 프로젝트 안이면 그 프로젝트의 여섯 화면. */
function useMenu() {
  // 메뉴는 하위 라우트보다 위에 있어 useParams 로는 :p 를 못 본다.
  const project = useMatch('/p/:p/*')?.params.p
  const { pathname } = useLocation()
  const here = pathname.replace(/\/+$/, '') || '/'
  // 경로가 똑같을 때만 켠다. 개요는 프로젝트 경로 그 자체라 앞부분만 맞추면 하위 화면에서 함께 켜진다.
  const items = (list: { to: string; label: StringKey }[]) => list.map(({ to, label }) => ({ to, label: t(label), isHere: to === here }))
  return {
    project,
    global: items(GLOBAL),
    ofProject:
      project === undefined ? [] : items(PROJECT.map(({ sub, label }) => ({ to: `/p/${encodeURIComponent(project)}${sub}`, label }))),
  }
}

type MenuItem = { to: string; label: string; isHere: boolean }

/** 로그인한 사람과 그 사람이 할 수 있는 일. */
export type NavAccount = { username: string; onLogout: () => void; onChangePassword: () => void }

/** 넓은 화면의 왼쪽 메뉴. 지금 화면은 aria-current 로 표시한다. */
export function Nav({ account }: { account: NavAccount }) {
  const { project, global, ofProject } = useMenu()
  const item = ({ to, label, isHere }: MenuItem) => (
    <SidebarItem key={to} href={to} isActive={isHere}>
      {label}
    </SidebarItem>
  )
  return (
    <Sidebar>
      <SidebarHeader>
        <Logo size="sm" />
      </SidebarHeader>
      <SidebarNav aria-label={t('nav.label')}>
        {global.map(item)}
        {project !== undefined && <SidebarSection title={project}>{ofProject.map(item)}</SidebarSection>}
      </SidebarNav>
      <SidebarFooter>
        <div className="flex w-full min-w-0 flex-col items-start gap-1">
          <span className="max-w-full truncate px-3 text-sub text-ui-muted">{account.username}</span>
          <Button color="neutral" buttonStyle="plain" onClick={account.onChangePassword}>
            {t('account.changePassword')}
          </Button>
          <Button color="neutral" buttonStyle="plain" onClick={account.onLogout}>
            {t('nav.logout')}
          </Button>
        </div>
      </SidebarFooter>
    </Sidebar>
  )
}

/** 좁은 화면의 서랍 메뉴. 지금 화면을 다시 눌러도 닫히게 누를 때마다 닫는다. */
export function NavDrawer(props: { isOpen: boolean; onOpenChange: (isOpen: boolean) => void; account: NavAccount }) {
  const { isOpen, onOpenChange, account } = props
  const { project, global, ofProject } = useMenu()
  const headingId = useId()
  const item = ({ to, label, isHere }: MenuItem) => (
    <ListItem key={to} href={to} isCurrent={isHere} title={label} onClick={() => onOpenChange(false)} />
  )
  return (
    <Drawer
      placement="start"
      size="sm"
      isDismissable
      title={t('nav.label')}
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      footer={
        <>
          <span className="mr-auto min-w-0 truncate text-sub text-ui-muted">{account.username}</span>
          {/* 창 위에 창을 겹치지 않는다. */}
          <Button
            color="neutral"
            onClick={() => {
              onOpenChange(false)
              account.onChangePassword()
            }}
          >
            {t('account.changePassword')}
          </Button>
          <Button color="neutral" onClick={account.onLogout}>
            {t('nav.logout')}
          </Button>
        </>
      }
    >
      <nav aria-label={t('nav.label')} className="flex flex-col gap-4">
        <List flush>{global.map(item)}</List>
        {project !== undefined && (
          <div className="flex flex-col gap-1">
            <span id={headingId} className="text-sub font-semibold text-ui-muted">
              {project}
            </span>
            <List flush aria-labelledby={headingId}>
              {ofProject.map(item)}
            </List>
          </div>
        )}
      </nav>
    </Drawer>
  )
}
