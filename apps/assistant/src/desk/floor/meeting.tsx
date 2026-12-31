'use client'
import { useEffect, useRef } from 'react'
import { drawParticipant, type Occupant } from './pixels'

function Guest({ person }: { person: Occupant }) {
  const el = useRef<HTMLCanvasElement>(null)
  const { name, id, hair, color, face, seat, role } = person
  useEffect(() => {
    const ctx = el.current?.getContext('2d')
    if (ctx) drawParticipant(ctx, { name, id, hair, color, face, seat, role })
  }, [name, id, hair, color, face, seat, role])
  return <canvas ref={el} width={110} height={115} aria-hidden />
}

export function PixelMeeting({
  team,
  light,
  selected,
  disabled,
  onPick,
  market,
  english,
}: {
  team: Occupant[]
  light: number
  selected: string[]
  disabled?: boolean
  onPick: (id: string) => void
  market?: boolean
  english?: boolean
}) {
  return (
    <div className={'pf-meeting' + (market ? ' pf-gold' : '')} data-light={light}>
      <div>
        {team.map((p, i) => (
          <button
            type="button"
            key={p.id}
            disabled={disabled}
            onClick={() => onPick(p.id)}
            title={p.name + ' · ' + p.role}
            aria-pressed={selected.includes(p.id)}
            aria-label={p.name + (market ? (english ? ' attendance' : ' 참석 여부') : ' 진행자 선택')}
            data-face-left={i >= team.length / 2}
          >
            <Guest person={p} />
            <span>
              {p.busy && <i />}
              {p.name}
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}
