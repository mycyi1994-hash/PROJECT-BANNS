'use client'
import type { ReactNode } from 'react'
import { Settings2 } from 'lucide-react'
export function PersonHeader({
  english,
  avatar,
  name,
  role,
  description,
  actions,
  edit,
}: {
  english?: boolean
  avatar: ReactNode
  name: string
  role: string
  description: string
  actions: ReactNode
  edit: () => void
}) {
  return (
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
  )
}
