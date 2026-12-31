'use client'
import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react'
import {
  Search,
  Plus,
  Settings2,
  X,
  ChevronDown,
  ArrowLeft,
  Menu,
  MessageSquare,
  UsersRound,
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
  personal: boolean
  children: ReactNode
  tools: ReactNode
  toggle: () => void
}

const RosterData = createContext<Frame | null>(null)
function Mark({ market }: { market?: boolean }) {
  return (
    <svg className="logotype" viewBox="0 0 32 32" aria-hidden>
      {market ? (
        <>
          <path
            fill="currentColor"
            d="M0 7h6v18H0zm9-5h10v5H9zm0 11h16v6H9zm0 12h10v5H9zm13-18h6v6h-6zm0 12h6v6h-6z"
          />
        </>
      ) : (
        <path
          fill="currentColor"
          d="M0 3h32v6H0zm0 9h10v6H0zm13 0h6v17h-6zm9 0h10v6H22zM5 21h5v5H5zm17 0h5v5h-5z"
        />
      )}
    </svg>
  )
}
export function Roster({ floating = false }: { floating?: boolean }) {
  const data = useContext(RosterData)
  if (!data) return null
  const { team, market, english, manage, add, floor, saved } = data
  const t = (ko: string, en: string) => (english ? en : ko)
  return (
    <section
      className={
        'teamIndex railBody ' + (market ? 'ds-nav ' : '') + (floating ? 'floating' : 'fixedIndex')
      }
      aria-label={t('팀원 목록', 'Team members')}
    >
      <div className="indexTitle">
        <strong>
          {t('팀원', 'Team')} <b>{team.length}</b>
        </strong>
        <button title={t('팀 관리 · 조직 템플릿', 'Manage team and templates')} onClick={manage}>
          {t('팀 관리', 'Manage team')}
        </button>
      </div>
      <div className="railPeople">
        {team.map((a) => (
          <div className="railItem" data-selected={a.active} key={a.id}>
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
      </div>
      <button
        disabled={team.length >= 10}
        className="hireLine"
        onClick={add}
        aria-label={market ? t('팀원 추가', 'Add member') : '직원 채용'}
      >
        <Plus />
        {team.length >= 10 ? t('정원 10명', 'All 10 seats filled') : t('팀원 추가', 'Add member')}
      </button>
      <span className="saveText">{saved}</span>
    </section>
  )
}
export function Rail(props: Frame) {
  const { market, english, drawer, close, home, links, account, personal, floor, tools, toggle } = props
  const t = (ko: string, en: string) => (english ? en : ko)
  const more = useRef<HTMLDetailsElement>(null)
  const teamDrop = useRef<HTMLDetailsElement>(null)
  const toggleButton = useRef<HTMLButtonElement>(null)
  function dismiss() {
    if (more.current) more.current.open = false
    if (teamDrop.current) teamDrop.current.open = false
  }
  useEffect(() => {
    const outside = (e: Event) => {
      if (more.current && !more.current.contains(e.target as Node)) more.current.open = false
      if (teamDrop.current && !teamDrop.current.contains(e.target as Node)) teamDrop.current.open = false
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismiss()
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [])
  const item = ({ title, open, current, count }: LinkItem) => (
    <button
      key={title}
      className="railLink"
      aria-current={current ? 'page' : undefined}
      onClick={() => {
        dismiss()
        open()
      }}
    >
      {title}
      {!!count && <sup>{count}</sup>}
    </button>
  )
  return (
    <RosterData.Provider value={props}>
      <header className={'mast ' + (market ? 'ds-nav ' : '') + (drawer ? 'open' : '')}>
        <div className="mastInner">
          <button
            className="menuSwitch"
            aria-label={t('메뉴', 'Menu')}
            ref={toggleButton}
            aria-expanded={drawer}
            onClick={drawer ? close : toggle}
          >
            {drawer ? <X /> : <Menu />}
          </button>
          <button className="signature" onClick={home} aria-label={market ? 'Banns' : 'TAO Office 홈'}>
            <Mark market={market} />
            {market ? (
              'BANNS'
            ) : (
              <>
                TAO <span>Office</span>
              </>
            )}
          </button>
          <div className="navigation">
            <nav aria-label={t('워크스페이스', 'Workspace')}>
              {links.slice(0, 4).map(item)}
              <details className="ink-more" ref={more}>
                <summary>
                  {t('더보기', 'More')} <ChevronDown />
                </summary>
                <div>{links.slice(4).map(item)}</div>
              </details>
            </nav>
            {(personal || floor) && !drawer && (
              <details className="peopleDrop" ref={teamDrop}>
                <summary>
                  <UsersRound />
                  {t('팀원', 'Team')}
                  <ChevronDown />
                </summary>
                <div onClick={dismiss}>
                  <Roster floating />
                </div>
              </details>
            )}
            {drawer && <Roster floating />}
          </div>
          {tools}
          <button
            className="settingsTrigger"
            title={market ? t('내 설정', 'Settings') : '오피스 설정'}
            aria-label={market ? t('내 설정', 'Settings') : '오피스 설정'}
            onClick={account}
          >
            <Settings2 />
          </button>
        </div>
      </header>
      {props.children}
    </RosterData.Provider>
  )
}
export function TopBar({
  market,
  english,
  workspace,
  configure,
  mode,
  onMode,
  onLang,
  search,
  live,
}: {
  market?: boolean
  english?: boolean
  workspace: string
  configure: () => void
  mode: string
  onMode: () => void
  onLang: () => void
  search: () => void
  live: boolean
}) {
  const t = (ko: string, en: string) => (english ? en : ko)
  return (
    <div className="studioBar">
      <button
        className="topSearch"
        aria-label={t('검색', 'Search')}
        title={t('검색', 'Search') + '  Ctrl K'}
        onClick={search}
      >
        <Search />
      </button>
      <button className="barCompany" onClick={configure}>
        {workspace}
      </button>
      <button className="barMode" onClick={onMode} data-live={live}>
        <i />
        {mode}
        <ChevronDown />
      </button>
      <button
        className="barLang"
        aria-label={market ? t('English', '한국어') : 'English tour'}
        onClick={onLang}
      >
        {market ? t('EN', '한국어') : 'EN'}
      </button>
    </div>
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
        <div className="staffPortrait">{avatar}</div>
        <div className="who">
          <div>
            <h1>{name}</h1>
            <strong>{role}</strong>
          </div>
          <p>{description}</p>
          <button className="staffEdit" onClick={edit}>
            <Settings2 />
            {english ? 'Edit teammate' : '직원 설정'}
          </button>
        </div>
        <div className="personActions">{actions}</div>
      </header>
    </>
  )
}
