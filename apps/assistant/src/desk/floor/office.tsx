'use client'
import { createPortal } from 'react-dom'
import { FloorBar } from '../workspaceShell'
import {
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKey,
  type ReactNode,
} from 'react'
import {
  ArrowLeft,
  ArrowUpRight,
  Eye,
  EyeOff,
  PanelRight,
  PencilLine,
  Undo2,
  Armchair,
  SlidersHorizontal,
  Check,
  ChevronDown,
  Maximize,
  MessageSquareText,
  Minus,
  Moon,
  Pause,
  Play,
  Plus,
  Sunrise,
  Sunset,
  UserRoundPlus,
  Video,
} from 'lucide-react'
import { drawStation, layout, WIDTH, HEIGHT, type Occupant } from './pixels'

interface FloorProps {
  team: Occupant[]
  selected: string
  onSelect: (id: string) => void
  onMove: (first: number, second: number) => void
  onHome: () => void
  onAdd: () => void
  onMeeting: () => void
  onChat: () => void
  onProfile: () => void
  renderFace: (member: Occupant, size: number) => ReactNode
  draftIds?: string[]
  draftLength?: number
  context?: string
  assignment: ReactNode
  children?: ReactNode
  market?: boolean
  english?: boolean
  paused: boolean
  quiet: boolean
  onQuiet: (value: boolean) => void
  light: number
  onLight: (value: number) => void
}

function Sprite({
  person,
  market,
  frozen,
  light,
  active,
}: {
  person: Occupant
  market: boolean
  frozen: boolean
  light: number
  active: boolean
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { id, name, role, seat, hair, face, color, busy } = person
  useEffect(() => {
    const c = canvas.current?.getContext('2d')
    if (!c) return
    let tick = 0
    const draw = () =>
      drawStation(c, { id, name, role, seat, hair, face, color, busy }, tick++, market, light, active)
    draw()
    if (frozen) return
    const timer = setInterval(
      () => {
        if (!document.hidden) draw()
      },
      busy ? 190 : 325,
    )
    return () => clearInterval(timer)
  }, [id, name, role, seat, hair, face, color, busy, market, frozen, light, active])
  return <canvas ref={canvas} width={174} height={118} aria-hidden />
}

export function PixelOffice({
  team,
  selected,
  onSelect,
  onMove,
  onHome,
  onAdd,
  onMeeting,
  onChat,
  onProfile,
  renderFace,
  draftIds = [],
  draftLength = 0,
  context,
  assignment,
  children,
  market = false,
  english = false,
  paused,
  quiet,
  onQuiet,
  light,
  onLight,
}: FloorProps) {
  const t = (ko: string, en: string) => (english ? en : ko)
  const seatGuide = useId()
  const stations = layout(team)
  const current = team.find((p) => p.id === selected) ?? team[0]
  const [hiddenFor, hideFor] = useState<string>()
  const [tools, options] = useState(false)
  const [edit, arrange] = useState(false)
  const [labels, showLabels] = useState<boolean>()
  // Drawing order follows employee IDs. Show positions by physical row and column.
  const seatRows = [
    stations.filter((d) => d.y < HEIGHT * 0.62),
    stations.filter((d) => d.y >= HEIGHT * 0.62),
  ]
    .filter((row) => row.length)
    .map((row) => row.sort((a, b) => a.x - b.x))
  const slots = new Map(
    seatRows.flatMap((row, i) => row.map(({ person }, j) => [person.id, (i ? 'B' : 'A') + (j + 1)])),
  )
  const atCapacity = team.length >= 10
  const [target, mark] = useState<string>()
  // Small screens open on the full room. Actual size remains available in View settings.
  const [zoom, scale] = useState<number | null>(null)
  const [exchange, remember] = useState<{ from: Occupant; to: Occupant }>()
  const [width, resize] = useState(0)
  const [reduced, motion] = useState(false)
  const [announcement, announce] = useState('')
  const scroll = useRef<HTMLDivElement>(null)

  const drag = useRef<{ x: number; y: number; left: number; top: number } | undefined>(undefined)
  const origin = team.find((p) => p.id === target)
  // Offer an undo only while both occupants still occupy the swapped seats.
  const reversible =
    exchange &&
    team.some((p) => p.id === exchange.from.id && p.seat === exchange.to.seat) &&
    team.some((p) => p.id === exchange.to.id && p.seat === exchange.from.seat)
  const dayParts = [t('노을', 'Dusk'), t('아침', 'Morning'), t('심야', 'Night')]
  const SkyIcon = [Sunset, Sunrise, Moon][light] ?? Sunset
  const short = width > 0 && width < 670
  const hidden = !!current && hiddenFor === current.id && !short
  const base = short ? Math.max(width, team.length > 7 ? 720 : 620) : width
  const fit = width ? width / base : 1
  const limit = Math.max(fit, zoom ?? fit)
  const showTags = edit || (labels ?? (width >= 550 || limit > fit))
  const frameWidth = Math.round(base * limit)
  const activeSeat = stations.find((s) => s.person.id === (origin ?? current)?.id)
  const focusX = activeSeat?.x ?? WIDTH / 2,
    focusY = activeSeat?.y ?? HEIGHT * 0.62
  useEffect(() => {
    const e = scroll.current!
    const measure = () => resize(e.clientWidth)
    const observer = new ResizeObserver(measure)
    observer.observe(e)
    measure()
    const mq = matchMedia('(prefers-reduced-motion: reduce)')
    const check = () => motion(mq.matches)
    check()
    mq.addEventListener('change', check)
    return () => {
      observer.disconnect()
      mq.removeEventListener('change', check)
    }
  }, [])
  useEffect(() => {
    const e = scroll.current
    if (!e || !frameWidth) return
    // Keep the selected desk in view on a phone and when zooming in.
    e.scrollTo({
      left: Math.round((focusX / WIDTH) * frameWidth - e.clientWidth / 2),
      top: Math.round(((focusY - 46) / WIDTH) * frameWidth - e.clientHeight / 2),
    })
  }, [frameWidth, focusX, focusY, width, activeSeat?.person.id])
  useEffect(() => {
    function cancel(ev: KeyboardEvent) {
      if (ev.key !== 'Escape' || paused) return
      if (target) mark(undefined)
      else if (edit) arrange(false)
      else if (tools) options(false)
      else scale(null)
    }
    window.addEventListener('keydown', cancel)
    return () => window.removeEventListener('keydown', cancel)
  }, [edit, target, paused, tools])

  function choose(p: Occupant) {
    if (!edit) {
      hideFor(undefined)
      onSelect(p.id)
      return
    }
    if (!origin) {
      mark(p.id)
      return
    }
    if (origin.id !== p.id) {
      remember({ from: origin, to: p })
      onMove(origin.seat, p.seat)
      announce(
        t(
          origin.name + ' · ' + p.name + ' 자리 교환 완료',
          origin.name + ' and ' + p.name + ' switched seats',
        ),
      )
    }
    mark(undefined)
  }
  // The team order differs from the visual seat order. Move to the closest
  // physical desk, without moving an occupant until Enter or Space is pressed.
  function navigate(event: ReactKey<HTMLButtonElement>, index: number) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const { key } = event
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(key)) return
    event.preventDefault()
    const desk = stations[index]
    const row = stations.filter((s) => Math.abs(s.y - desk.y) < HEIGHT / 5).sort((a, b) => a.x - b.x)
    const column = row.indexOf(desk)
    const next =
      key === 'Home'
        ? row[0]
        : key === 'End'
          ? row.at(-1)
          : key === 'ArrowLeft'
            ? row[column - 1]
            : key === 'ArrowRight'
              ? row[column + 1]
              : stations
                  .filter((s) => !row.includes(s) && (key === 'ArrowUp' ? s.y < desk.y : s.y > desk.y))
                  .sort((a, b) => Math.abs(a.x - desk.x) - Math.abs(b.x - desk.x))[0]
    if (!next || next === desk) return
    const el =
      event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('.pf-desk')[
        stations.indexOf(next)
      ]
    el?.focus({ preventScroll: !edit })
    if (!edit) choose(next.person)
  }
  const bar = useContext(FloorBar)
  const controls = (
    <div className="roomBar pf-header">
      <button className="pf-home" aria-label={t('팀 홈', 'Team home')} onClick={onHome}>
        <ArrowLeft />
        <span>{t('팀 홈', 'Team home')}</span>
      </button>
      <span className="oh-location">{t('픽셀 오피스', 'Pixel office')}</span>
      <i className="pf-line" />
      <span className="pf-count">
        <Armchair />
        {team.length} / 10
      </span>
      <button
        className="pf-text pf-adjust"
        aria-label={t('공간 설정', 'View settings')}
        title={t('공간 설정', 'View settings')}
        aria-expanded={tools}
        onClick={() => {
          options(!tools)
          arrange(false)
          mark(undefined)
        }}
      >
        <SlidersHorizontal />
        <span>{t('공간 설정', 'View settings')}</span>
      </button>
      {current && !edit && (
        <button
          className="pf-side-toggle"
          title={t('업무 패널', 'Work panel')}
          aria-label={t('업무 패널', 'Work panel')}
          aria-expanded={!hidden}
          onClick={() => hideFor(hidden ? undefined : current.id)}
        >
          <PanelRight />
        </button>
      )}
      <button className="pf-primary" onClick={onMeeting} disabled={team.length === 0}>
        <Video />
        {t(market ? '팀 회의' : '회의 소집', 'Team review')}
      </button>
    </div>
  )
  const hint = origin
    ? t(origin.name + '의 자리에 앉을 팀원을 고르세요.', 'Choose a teammate to swap with ' + origin.name)
    : t('자리를 바꿀 두 사람을 선택하세요', 'Select two people to swap seats')
  return (
    <section
      className={'pf-office' + (market ? ' pf-market' : '')}
      data-panel={!!current && (!hidden || edit)}
      aria-label={t('픽셀 오피스', 'Pixel office')}
    >
      {bar ? createPortal(controls, bar) : controls}
      {tools && (
        <div className="pf-tools">
          <button
            className="pf-text pf-hire"
            disabled={atCapacity}
            aria-label={t(market ? '팀원 추가' : '직원 추가', 'Add member')}
            onClick={onAdd}
            title={atCapacity ? t('모든 좌석이 찼습니다', 'All seats occupied') : undefined}
          >
            {atCapacity ? <Armchair /> : <UserRoundPlus />}
            {atCapacity
              ? t('정원 10명', '10 seats full')
              : t(market ? '팀원 추가' : '직원 추가', 'Add member')}
          </button>

          <button
            onClick={() => {
              arrange(!edit)
              mark(undefined)
              remember(undefined)
              announce('')
            }}
            aria-pressed={edit}
            disabled={team.length < 2}
          >
            {edit ? <Check /> : <Armchair />}
            {edit ? t('배치 완료', 'Done') : t('자리 배치', 'Arrange')}
          </button>
          <i className="pf-line" />
          <label className="pf-ambient">
            <SkyIcon />
            {dayParts[light]}
            <ChevronDown />
            <select
              aria-label={t('창밖 풍경', 'Window view')}
              value={light}
              onChange={(e) => onLight(Number(e.target.value))}
            >
              {dayParts.map((name, index) => (
                <option value={index} key={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <button
            className="pf-icon pf-show-names"
            aria-label={t('좌석 이름 표시', 'Show seat names')}
            aria-pressed={showTags}
            title={showTags ? t('이름 숨기기', 'Hide names') : t('이름 표시', 'Show names')}
            disabled={edit}
            onClick={() => showLabels(!showTags)}
          >
            {showTags ? <Eye /> : <EyeOff />}
          </button>
          {!reduced && (
            <button
              className="pf-icon"
              aria-pressed={quiet}
              title={quiet ? t('움직임 재생', 'Resume motion') : t('움직임 멈추기', 'Pause motion')}
              aria-label={t('움직임 줄이기', 'Reduce motion')}
              onClick={() => onQuiet(!quiet)}
            >
              {quiet ? <Play /> : <Pause />}
            </button>
          )}
          <div className="pf-zoom">
            <button
              className="pf-icon"
              aria-label={t('축소', 'Zoom out')}
              disabled={limit <= fit}
              onClick={() => scale(Math.max(fit, limit - 0.25))}
            >
              <Minus />
            </button>
            <button
              className="pf-percent"
              title={t('기본 크기', 'Actual size')}
              onClick={() => scale(1)}
            >
              {Math.round(limit * 100)}%
            </button>
            <button
              className="pf-icon"
              aria-label={t('확대', 'Zoom in')}
              disabled={limit >= 2}
              onClick={() => scale(Math.min(2, limit + 0.25))}
            >
              <Plus />
            </button>
            <i className="pf-line" />
            <button
              className="pf-icon"
              title={t('화면에 맞추기', 'Fit view')}
              aria-label={t('화면에 맞추기', 'Fit view')}
              onClick={() => scale(null)}
            >
              <Maximize />
            </button>
          </div>
        </div>
      )}
      <div className="pf-layout">
        <div className="pf-scene">
          <div className="pf-stage" data-edit={edit}>
            <div
              className="pf-scroll"
              ref={scroll}
              style={{
                height: width ? Math.round((base * Math.min(limit, 1) * HEIGHT) / WIDTH) : undefined,
                cursor: limit > fit ? 'grab' : 'default',
              }}
              onPointerDown={(event) => {
                if (
                  event.pointerType !== 'mouse' ||
                  event.button !== 0 ||
                  limit <= fit ||
                  (event.target as HTMLElement).closest('button')
                )
                  return
                const el = event.currentTarget
                el.setPointerCapture(event.pointerId)
                drag.current = {
                  x: event.clientX,
                  y: event.clientY,
                  left: el.scrollLeft,
                  top: el.scrollTop,
                }
              }}
              onPointerMove={(event) => {
                if (!drag.current) return
                const { x, y, left, top } = drag.current
                event.currentTarget.scrollTo(left + x - event.clientX, top + y - event.clientY)
              }}
              onLostPointerCapture={() => {
                drag.current = undefined
              }}
            >
              <div
                className="pf-space"
                role="group"
                aria-label={t('직원 좌석', 'Team seats')}
                aria-describedby={seatGuide}
                data-small={frameWidth < 550}
                data-labels={showTags}
                data-light={light}
                style={{ width: frameWidth || '100%' }}
              >
                {stations.map(({ person: p, x, y, width: w, flip }, index) => {
                  const hasDraft = draftIds.includes(p.id)
                  const focused = edit ? origin?.id === p.id : current?.id === p.id
                  return (
                    <button
                      key={p.id}
                      className="pf-desk"
                      aria-label={
                        p.name + t(edit ? ' 자리 선택' : ' 좌석', edit ? ' swap seat' : ' seat')
                      }
                      aria-pressed={focused}
                      aria-describedby={seatGuide + '-desk-' + index}
                      tabIndex={edit || focused ? 0 : -1}
                      onKeyDown={(event) => navigate(event, index)}
                      title={
                        p.name +
                        ' · ' +
                        p.role +
                        (hasDraft ? t(' · 미전송 초안', ' · Unsent brief') : '')
                      }
                      onClick={() => choose(p)}
                      style={{
                        left: (x / WIDTH) * 100 + '%',
                        top: (y / HEIGHT) * 100 + '%',
                        width: (w / WIDTH) * 100 + '%',
                      }}
                      data-flip={flip}
                      data-swapped={
                        !!(
                          edit &&
                          !origin &&
                          reversible &&
                          (p.id === exchange.from.id || p.id === exchange.to.id)
                        )
                      }
                    >
                      <Sprite
                        person={p}
                        market={market}
                        frozen={quiet || paused || reduced}
                        light={light}
                        active={focused}
                      />
                      <span className="pf-sr" id={seatGuide + '-desk-' + index}>
                        {p.role}
                        {hasDraft ? t(' · 보내지 않은 초안', ' · Unsent brief') : ''}
                      </span>
                      <span className="pf-label">
                        {p.busy && <i />}
                        {edit && <span className="pf-code">{slots.get(p.id)}</span>}
                        {!edit && hasDraft && <PencilLine className="pf-pencil" aria-hidden />}
                        <b>{p.name}</b>
                      </span>
                    </button>
                  )
                })}
                {!team.length && (
                  <button className="pf-primary pf-empty" onClick={onAdd}>
                    <Plus />
                    {t('첫 직원 채용', 'Add first member')}
                  </button>
                )}
              </div>
            </div>
            {limit > fit && !tools && (
              <button className="pf-reset" onClick={() => scale(null)}>
                <Maximize />
                {t('전체 보기', 'Fit view')}
              </button>
            )}
            <span className="pf-sr" id={seatGuide}>
              {t('방향키로 옆자리로 이동합니다.', 'Use arrow keys to move between desks.')}
            </span>
            <span className="pf-sr" aria-live="polite">
              {announcement}
            </span>
          </div>
          {current && !edit && short && (
            <div
              className="pf-roster"
              style={{ '--pf-team-columns': Math.min(5, team.length) } as CSSProperties}
            >
              {seatRows.flat().map(({ person: p }) => (
                <button
                  key={p.id}
                  aria-pressed={p.id === current.id}
                  aria-label={p.name + t(' 선택', ' select')}
                  title={p.name + ' · ' + p.role}
                  onClick={() => choose(p)}
                >
                  {renderFace(p, 26)}
                  <span>{p.name}</span>
                  {draftIds.includes(p.id) && (
                    <PencilLine className="pf-pencil" aria-label={t('미전송 초안', 'Unsent brief')} />
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
        {current && edit && (
          <div
            className="pf-details pf-work pf-arrange"
            role="region"
            aria-label={t('좌석 명부', 'Seating list')}
          >
            <h3>{t('자리 교환', 'Swap seats')}</h3>
            {edit && (
              <div className="pf-instruction" data-undo={!!(reversible && !origin)}>
                {reversible && !origin ? (
                  <>
                    <span>{announcement}</span>
                    <button
                      aria-label={t('자리 교환 되돌리기', 'Undo seat swap')}
                      onClick={() => {
                        onMove(exchange.from.seat, exchange.to.seat)
                        remember(undefined)
                        announce(t('이전 자리로 복원했습니다.', 'Restored previous seats.'))
                      }}
                    >
                      <Undo2 />
                      {t('되돌리기', 'Undo')}
                    </button>
                  </>
                ) : (
                  <span role="status">{hint}</span>
                )}
              </div>
            )}

            <div className="pf-seat-map">
              {seatRows.map((row, index) => (
                <div key={index}>
                  <h4>{index ? t('안쪽', 'Inside') : t('창가', 'Window')}</h4>
                  {row.map(({ person: p }) => (
                    <button
                      key={p.id}
                      type="button"
                      aria-pressed={origin?.id === p.id}
                      title={p.name + ' · ' + p.role}
                      data-swapped={
                        !!(
                          !origin &&
                          reversible &&
                          (p.id === exchange.from.id || p.id === exchange.to.id)
                        )
                      }
                      onClick={() => choose(p)}
                    >
                      <span>{slots.get(p.id)}</span>
                      {renderFace(p, 26)}
                      <b>{p.name}</b>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          </div>
        )}
        {current && !hidden && !edit && (
          <div
            className="pf-details pf-work"
            role="region"
            aria-label={current.name + t(' 담당 업무', ' assignments')}
          >
            <div className="pf-identity">
              <div className="pf-contact">
                <button
                  className="pf-member"
                  onClick={onProfile}
                  title={t('직원 업무 공간', 'Member workspace')}
                  aria-label={current.name + t(' 업무 공간', ' workspace')}
                >
                  {renderFace(current, 52)}
                  <span>
                    <b>
                      {current.name} <ArrowUpRight aria-hidden />
                    </b>
                    <small>{current.role}</small>
                  </span>
                </button>
                <button
                  className="pf-chat"
                  aria-label={t('1:1 대화', 'Chat')}
                  onClick={onChat}
                  title={t('1:1 대화', 'Chat')}
                >
                  <MessageSquareText />
                  {t('대화', 'Chat')}
                </button>
              </div>
              {context &&
                (context.length > (english ? 95 : 58) ? (
                  <details key={current.id} className="pf-role">
                    <summary>
                      <span>{context}</span>
                      <ChevronDown />
                    </summary>
                  </details>
                ) : (
                  <p className="pf-role">{context}</p>
                ))}
              <div className="pf-assignment">{assignment}</div>
            </div>
            <div className="pf-action">
              {!market && (
                <div className="pf-brief-caption">
                  <span className="pf-brief-name">새 업무 지시</span>
                  <span className="pf-key-hint">Enter 검토 · Shift+Enter 줄바꿈</span>
                  {draftLength >= 1250 ? (
                    <span className="pf-limit" data-full={draftLength === 1400}>
                      {draftLength.toLocaleString('ko-KR')} / 1,400
                    </span>
                  ) : (
                    draftIds.includes(current.id) && (
                      <span className="pf-draft-status">
                        <PencilLine aria-hidden />
                        미전송 초안
                      </span>
                    )
                  )}
                </div>
              )}
              {children}
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
