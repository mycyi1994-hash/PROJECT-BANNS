'use client'
import type { ReactNode } from 'react'
import {
  Search,
  Plus,
  Settings2,
  X,
  ChevronRight,
  ChevronDown,
  Ellipsis,
  ArrowLeft,
  PanelLeft,
  Menu,
  Globe2,
  MessageSquare,
  UserRound,
  type LucideIcon,
} from 'lucide-react'

export type LinkItem = {
  title: string
  icon: LucideIcon
  open: () => void
  current?: boolean
  count?: number
}
type PersonLink = {
  id: string
  name: string
  role: string
  face: ReactNode
  select: () => void
  active: boolean
  chat: () => void
}
type Frame = {
  market?: boolean
  english?: boolean
  drawer: boolean
  close: () => void
  home: () => void
  search: () => void
  account: () => void
  add: () => void
  manage: () => void
  saved: string
  links: LinkItem[]
  team: PersonLink[]
  floor: boolean
}

export function Sign({ market = false }: { market?: boolean }) {
  return (
    <svg className="studioMark" viewBox="0 0 32 32" fill="none" aria-hidden="true">
      {market ? (
        <>
          <path d="M16 1 29 8.5 16 16 3 8.5Z" fill="currentColor" />
          <path d="m3 13 13 7.5 13-7.5v5L16 25.5 3 18Z" fill="currentColor" opacity=".85" />
          <path d="m3 21 13 7.5L29 21v3L16 31.5 3 24Z" fill="currentColor" opacity=".48" />
        </>
      ) : (
        <>
          <path d="M2 5h28l-4 6H19v17l-6-3.5V11H6Z" fill="currentColor" />
          <path d="M5 13h5.5v10L5 20ZM21.5 13H27v7l-5.5 3Z" fill="currentColor" opacity=".65" />
        </>
      )}
    </svg>
  )
}
export function Rail({
  market,
  english,
  drawer,
  close,
  home,
  search,
  account,
  add,
  manage,
  saved,
  links,
  team,
  floor,
}: Frame) {
  const t = (ko: string, en: string) => (english ? en : ko)
  const item = ({ title, icon: Icon, open, current, count }: LinkItem) => (
    <button key={title} className="railLink" aria-current={current ? 'page' : undefined} onClick={open}>
      <Icon />
      <span>{title}</span>
      {!!count && <strong>{count}</strong>}
    </button>
  )
  return (
    <aside className={'studioRail ' + (drawer ? 'visible' : '')} aria-label={t('사이드바', 'Sidebar')}>
      <div className="railHead">
        <button className="wordmark" onClick={home} aria-label={market ? 'Banns' : 'TAO Office 홈'}>
          <Sign market={market} />
          {market ? 'BANNS' : 'TAO Office'}
        </button>
        <button className="railClose" onClick={close} aria-label={t('사이드바 닫기', 'Close sidebar')}>
          <X />
        </button>
      </div>
      <div className={'railBody ' + (market ? 'ds-nav' : 'sideScroll')}>
        <button onClick={search} className="railSearch" aria-label={t('검색', 'Search')}>
          <Search />
          {t('검색', 'Search')}
          <kbd>Ctrl K</kbd>
        </button>
        <nav aria-label={t('워크스페이스', 'Workspace')}>
          {links.slice(0, 4).map(item)}
          <details className="ink-more">
            <summary>
              <Ellipsis />
              {t('더보기', 'More')}
              <ChevronDown />
            </summary>
            {links.slice(4).map(item)}
          </details>
        </nav>
        <div className="railHeading">
          <button
            onClick={manage}
            aria-label={t('팀 관리', 'Manage team')}
            title={t('팀 관리 · 조직 템플릿', 'Manage team and templates')}
          >
            {t('AI 팀', 'AI team')}
            <span>{team.length}</span>
            <ChevronRight />
          </button>
          <button
            disabled={team.length >= 10}
            onClick={add}
            aria-label={market ? t('팀원 추가', 'Add member') : '직원 채용'}
            title={t('팀원 추가', 'Add member')}
          >
            <Plus />
          </button>
        </div>
        <div className="railPeople">
          {team.map((a) => (
            <div className="railItem" key={a.id} data-current={a.active}>
              <button
                className={market ? 'ds-person' : 'workerLink'}
                aria-label={a.name + (floor ? t(' 좌석으로 이동', ' locate') : t(' 프로필', ' profile'))}
                aria-current={a.active ? 'true' : undefined}
                onClick={a.select}
                title={a.name + ' · ' + a.role}
              >
                {a.face}
                <span>
                  <b>{a.name}</b>
                  <small>{a.role}</small>
                </span>
              </button>
              <button
                className="railTalk"
                onClick={a.chat}
                title={t('바로 대화', 'Quick chat')}
                aria-label={a.name + t('와 바로 대화', ' quick chat')}
              >
                <MessageSquare />
              </button>
            </div>
          ))}
          {!team.length && (
            <button className="railLink" onClick={add}>
              <Plus />
              {t('직원 추가', 'Add member')}
            </button>
          )}
        </div>
      </div>
      <footer>
        <button
          className="railAccount"
          onClick={account}
          aria-label={market ? t('내 설정', 'Settings') : '오피스 설정'}
        >
          <i>
            <UserRound />
          </i>
          <span>
            <b>{market ? t('내 계정', 'My account') : '대표'}</b>
            <small>{saved}</small>
          </span>
          <Settings2 />
        </button>
      </footer>
    </aside>
  )
}
export function TopBar({
  market,
  english,
  collapsed,
  drawer,
  toggle,
  workspace,
  name,
  configure,
  mode,
  onMode,
  onLang,
  search,
  live,
}: {
  market?: boolean
  english?: boolean
  collapsed: boolean
  drawer: boolean
  toggle: (narrow: boolean) => void
  workspace: string
  name: string
  configure: () => void
  mode: string
  onMode: () => void
  onLang: () => void
  search: () => void
  live: boolean
}) {
  const t = (ko: string, en: string) => (english ? en : ko)
  return (
    <header className="studioBar">
      <button
        className="barToggle"
        onClick={() => toggle(false)}
        aria-expanded={!collapsed}
        aria-label={t('사이드바 전환', 'Toggle sidebar')}
      >
        <PanelLeft />
      </button>
      <button
        className="barMenu"
        onClick={() => toggle(true)}
        aria-expanded={drawer}
        aria-label={t('메뉴', 'Menu')}
      >
        <Menu />
      </button>
      <i />
      <button className="barCompany" onClick={configure}>
        {market && <em />}
        <span>{workspace}</span>
      </button>
      <ChevronRight />
      <strong>{name}</strong>
      <div className="barEnd">
        <button className="barMenu" aria-label={t('통합 검색', 'Quick search')} onClick={search}>
          <Search />
        </button>
        <button
          className="barLang"
          aria-label={market ? t('English', '한국어') : 'English tour'}
          onClick={onLang}
        >
          <Globe2 />
          {market ? t('EN', '한국어') : 'EN Tour'}
        </button>
        <button className="barMode" onClick={onMode} data-live={live}>
          <i />
          {mode}
          <ChevronDown />
        </button>
      </div>
    </header>
  )
}

export function PersonHeader({
  english,
  back,
  onBack,
  avatar,
  name,
  role,
  description,
  actions,
  edit,
}: {
  english?: boolean
  back: string
  onBack: () => void
  avatar: ReactNode
  name: string
  role: string
  description: string
  actions: ReactNode
  edit: () => void
}) {
  return (
    <>
      <button onClick={onBack} className="personBack">
        <ArrowLeft />
        {back}
      </button>
      <header className="personHero">
        {avatar}
        <div className="who">
          <div>
            <h1>{name}</h1>
            <strong>{role}</strong>
          </div>
          <p>{description}</p>
        </div>
        <div className="personActions">
          {actions}
          <button
            className="studioSoft"
            aria-label={english ? 'Edit teammate' : '직원 설정'}
            title={english ? 'Edit teammate' : '직원 설정'}
            onClick={edit}
          >
            <Settings2 />
          </button>
        </div>
      </header>
    </>
  )
}
