'use client'
import { createContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import {
  ArrowLeft,
  ChevronDown,
  Ellipsis,
  PanelsTopLeft,
  ArrowUpRight,
  Wrench,
  Building2,
  ChevronRight,
  Menu,
  MessageSquare,
  PanelLeft,
  Plus,
  Search,
  Settings,
  X,
  type LucideIcon,
} from 'lucide-react'
import { DotFace } from './dotFaces'

// Let the floor put its controls in the same title bar as other destinations.
export const FloorBar = createContext<HTMLDivElement | null>(null)
type Item = [LucideIcon, string, () => void, number?]
type Member = {
  name: string
  role: string
  face: number
  selected: boolean
  open: () => void
  chat: () => void
}
type Props = {
  enterOffice: () => void
  home: () => void
  drawer: boolean
  menu: (value: boolean) => void
  search: () => void
  members: Member[]
  add: () => void
  manage: () => void
  settings: () => void
  links: Item[]
  tools: Item[]
  bottom?: Item
  extra?: ReactNode
  language?: ReactNode
  status: string
  live: boolean
  connection: () => void
  workspace: string
  recent?: { name: string; open: () => void }[]
  page: 'home' | 'office' | 'person'
  back?: { name: string; run: () => void }
  actions?: ReactNode
  english?: boolean
  children: ReactNode
}
export function Brand() {
  return (
    <svg
      className="oh-mark"
      viewBox="0 0 16 16"
      fill="currentColor"
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      <path d="M0 3h3v10H0zm5-3h6v3H5zm-5 6h13v4H0zm5 7h6v3H5zm7-10h3v3h-3zm0 7h3v3h-3z" />
    </svg>
  )
}
const subscribeShortcut = () => () => {}
export function WorkspaceShell({
  enterOffice,
  home,
  drawer,
  menu,
  search,
  members,
  add,
  manage,
  settings,
  links,
  tools,
  bottom,
  extra,
  language,
  status,
  live,
  connection,
  page,
  workspace,
  recent = [],
  back,
  actions,
  english,
  children,
}: Props) {
  const t = (ko: string, en: string) => (english ? en : ko)
  const [collapsed, collapse] = useState(false)
  const selected = members.find((m) => m.selected)
  const storageKey = 'banns' + ':navigation'
  const [bar, attach] = useState<HTMLDivElement | null>(null)
  const [rosterShown, setRoster] = useState(true)
  const office = page === 'office'
  const [showTools, toggleTools] = useState(false)
  const more = useRef<HTMLDetailsElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const dismiss = useRef<HTMLButtonElement>(null)
  const wasOpen = useRef(false)
  const shortcut = useSyncExternalStore(
    subscribeShortcut,
    () => (/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K'),
    () => 'Ctrl K',
  )
  useEffect(() => {
    try {
      if (localStorage.getItem(storageKey) === 'compact') queueMicrotask(() => collapse(true))
    } catch {}
    function close(event: Event) {
      if (event.target instanceof Element && !event.target.closest('.utilities,.toolLinks'))
        toggleTools(false)
      const options = more.current
      if (options?.open && event.target instanceof Node && !options.contains(event.target))
        options.open = false
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') toggleTools(false)
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        event.code === 'Backslash' &&
        !event.repeat &&
        window.matchMedia('(min-width:941px)').matches &&
        !document.querySelector('dialog[open]')
      ) {
        event.preventDefault()
        collapse((previous) => !previous)
        return
      }
      const options = more.current
      if (event.key === 'Escape' && options?.open) {
        event.stopPropagation()
        options.open = false
        options.querySelector('summary')?.focus()
      }
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('focusin', close)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('focusin', close)
      document.removeEventListener('keydown', escape)
    }
  }, [storageKey])
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, collapsed ? 'compact' : 'normal')
    } catch {}
  }, [collapsed, storageKey])
  useEffect(() => {
    if (drawer) dismiss.current?.focus({ preventScroll: true })
    else if (wasOpen.current && !document.querySelector('dialog[open]'))
      trigger.current?.focus({ preventScroll: true })
    wasOpen.current = drawer
  }, [drawer])
  const product = 'BANNS'
  useEffect(() => {
    const desktop = window.matchMedia('(min-width:941px)')
    const change = () => {
      if (desktop.matches) menu(false)
    }
    desktop.addEventListener('change', change)
    return () => desktop.removeEventListener('change', change)
  }, [menu])
  const link = ([Icon, label, open, count]: Item) => (
    <button
      className="oh-nav"
      key={label}
      onClick={() => {
        menu(false)
        open()
      }}
    >
      <Icon />
      <span>{label}</span>
      {!!count && <b>{count}</b>}
    </button>
  )
  const title = t('업무 공간', 'Workspace')
  return (
    <div
      className={'oh-area' + (collapsed ? ' oh-slim' : '') + (drawer ? ' oh-show' : '')}
      data-screen={page}
    >
      <div className="oh-panel" role="navigation" aria-label={t('팀 탐색', 'Workspace navigation')}>
        <div className="oh-brand">
          <button className="oh-logotype" onClick={home} aria-label={product + t(' 홈', ' home')}>
            <Brand />
            <span>{product}</span>
          </button>
          <button
            className="oh-icon oh-collapse"
            aria-keyshortcuts={'Control+\\ Meta+\\'}
            title={t('사이드바 전환', 'Toggle sidebar') + ' · ' + shortcut.replace('K', '\\')}
            aria-label={t('사이드바 접기', 'Collapse sidebar')}
            onClick={() => collapse(true)}
          >
            <PanelLeft />
          </button>
          <button
            ref={dismiss}
            className="oh-icon oh-phone"
            aria-label={t('탐색 닫기', 'Close menu')}
            onClick={() => menu(false)}
          >
            <X />
          </button>
        </div>
        <div className="oh-links">
          <button
            className="oh-search"
            aria-keyshortcuts="Control+k Meta+k"
            aria-label={t('검색', 'Search')}
            onClick={search}
          >
            <Search />
            <span>{t('검색', 'Search')}</span>
            <kbd>{shortcut}</kbd>
          </button>
          <button className="oh-nav" onClick={home} aria-current={page === 'home' ? 'page' : undefined}>
            <PanelsTopLeft />
            <span>{title}</span>
          </button>
          {links.map(link)}
          <div className="oh-group">
            <button
              className="oh-fold"
              aria-controls="member-list"
              aria-expanded={rosterShown}
              onClick={() => setRoster((shown) => !shown)}
            >
              {t('팀원', 'Team')} <span>{members.length}</span>
              <ChevronDown />
            </button>
            <button
              className="memberControl"
              title={t('팀 관리', 'Manage team')}
              onClick={manage}
              aria-label={t('팀 관리', 'Manage team')}
            >
              {t('관리', 'Manage')}
            </button>
            <button
              className="oh-icon"
              title={
                members.length >= 10
                  ? t('정원 10명', 'All 10 seats filled')
                  : t('팀원 추가', 'Add member')
              }
              aria-label={t('팀원 추가', 'Add member')}
              onClick={add}
              disabled={members.length >= 10}
            >
              <Plus />
            </button>
          </div>
          <div id="member-list" className="oh-staff" hidden={!rosterShown}>
            {members.map((m, index) => (
              <div className="oh-worker" key={index} data-selected={m.selected}>
                <button
                  className="oh-bio"
                  onClick={office ? m.open : m.chat}
                  aria-current={m.selected ? 'true' : undefined}
                  aria-label={
                    m.name + (office ? t(' 좌석으로 이동', ' locate') : t('와 바로 대화', ' chat'))
                  }
                  title={m.name + ' · ' + m.role + (office ? '' : t(' · 대화', ' · Chat'))}
                >
                  <span className="oh-face">
                    <DotFace face={m.face} />
                  </span>
                  <span className="oh-meta">
                    <strong>{m.name}</strong>
                    <small>{m.role}</small>
                  </span>
                </button>
                <button
                  className="oh-icon oh-msg"
                  onClick={office ? m.chat : m.open}
                  aria-label={m.name + (office ? t('와 바로 대화', ' chat') : t(' 프로필', ' profile'))}
                  title={office ? t('1:1 대화', 'Chat') : t('직원 정보', 'Profile')}
                >
                  {office ? <MessageSquare /> : <ArrowUpRight />}
                </button>
              </div>
            ))}
            {!members.length && (
              <button className="oh-nav" onClick={manage}>
                <Plus />
                {t('팀 구성', 'Set up team')}
              </button>
            )}
          </div>
          {!!recent.length && (
            <section className="recentThreads">
              <h2>{t('최근 대화', 'Recent chats')}</h2>
              {recent.slice(0, 4).map((item, i) => (
                <button
                  className="oh-nav"
                  key={i}
                  onClick={() => {
                    menu(false)
                    item.open()
                  }}
                  title={item.name}
                >
                  <MessageSquare />
                  <span>{item.name}</span>
                </button>
              ))}
            </section>
          )}
        </div>
        <div className="oh-base">
          <button
            className="oh-nav oh-enter"
            onClick={() => {
              menu(false)
              enterOffice()
            }}
            aria-label={t('픽셀 오피스', 'Pixel office')}
            aria-current={page === 'office' ? 'page' : undefined}
          >
            <Building2 />
            <span>{t('픽셀 오피스', 'Pixel office')}</span>
          </button>
          <button
            className="oh-nav utilities"
            aria-expanded={showTools}
            onClick={() => toggleTools(!showTools)}
          >
            <Wrench />
            <span>{t('업무 도구', 'Tools')}</span>
            <ChevronDown />
          </button>
          {showTools && (
            <div className="toolLinks" onClick={() => toggleTools(false)}>
              {tools.map(link)}
              {bottom && link(bottom)}
            </div>
          )}
          <div className="oh-settings">
            {link([Settings, t('설정', 'Settings'), settings])}
            {extra && (
              <details className="oh-extra" ref={more}>
                <summary aria-label={t('더보기', 'More')}>
                  <Ellipsis />
                </summary>
                <div
                  className="oh-options"
                  onClick={(event) => {
                    const d = event.currentTarget.closest('details')
                    if (d) d.open = false
                  }}
                >
                  {extra}
                </div>
              </details>
            )}
          </div>
        </div>
      </div>
      <div className="oh-main" role="main" inert={drawer}>
        <div className="oh-top">
          <button
            aria-label={t('메뉴', 'Menu')}
            ref={trigger}
            className="oh-phone oh-icon"
            aria-expanded={drawer}
            onClick={() => menu(true)}
          >
            <Menu />
          </button>
          {collapsed && (
            <button
              className="oh-icon oh-collapse"
              aria-keyshortcuts={'Control+\\ Meta+\\'}
              title={t('사이드바 전환', 'Toggle sidebar') + ' · ' + shortcut.replace('K', '\\')}
              aria-label={t('사이드바 펼치기', 'Expand sidebar')}
              onClick={() => collapse(false)}
            >
              <PanelLeft />
            </button>
          )}
          <div ref={attach} className="pf-office oh-bar" hidden={!office} />{' '}
          {back ? (
            <button className="personBack" onClick={back.run}>
              <ArrowLeft />
              {back.name}
            </button>
          ) : (
            !office && (
              <div className="oh-crumb" title={workspace}>
                {workspace}
              </div>
            )
          )}
          {back && selected && (
            <span className="oh-current">
              <ChevronRight />
              <span className="oh-face">
                <DotFace face={selected.face} />
              </span>
              {selected.name}
            </span>
          )}
          {!office && (
            <button
              className="oh-icon oh-nowSearch"
              aria-label={t('검색 열기', 'Open search')}
              onClick={search}
            >
              <Search />
            </button>
          )}
          <div className="oh-actions">
            {language}
            {!office && (
              <button className="oh-mode" onClick={connection} aria-label={status}>
                <i data-live={live} />
                {status}
                <ChevronDown />
              </button>
            )}
            {!office && actions}
          </div>
        </div>
        <FloorBar.Provider value={bar}>{children}</FloorBar.Provider>
      </div>
    </div>
  )
}
