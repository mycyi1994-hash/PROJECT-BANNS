'use client'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowDownUp, CornerDownLeft, X, Search } from 'lucide-react'

export function MatchText({ text, value }: { text: string; value: string }) {
  const part = value.trim()
  const at = text.toLowerCase().indexOf(part.toLowerCase())
  if (!part || at < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, at)}
      <mark>{text.slice(at, at + part.length)}</mark>
      {text.slice(at + part.length)}
    </>
  )
}

// Keep focus and the IME composition in the input. Tab still visits the actual buttons.
export function CommandList({
  value,
  change,
  label,
  placeholder,
  items: all,
  english,
}: {
  value: string
  change: (value: string) => void
  label: string
  placeholder: string
  items: { id: string; group?: string; name: string; content: ReactNode; run: () => void }[]
  english?: boolean
}) {
  const [cursor, move] = useState(0)
  const [group, choose] = useState('')
  const groups = Array.from(new Set(all.map((item) => item.group).filter((key): key is string => !!key)))
  const active = groups.includes(group) ? group : ''
  const items = active ? all.filter((item) => item.group === active) : all
  const index = Math.min(cursor, items.length - 1)
  const field = useRef<HTMLInputElement>(null)
  const results = useRef<HTMLDivElement>(null)
  function scope(key: string) {
    choose(key)
    move(0)
    field.current?.focus()
    results.current?.scrollTo(0, 0)
  }
  function clear() {
    change('')
    scope('')
  }
  useEffect(() => {
    const frame = requestAnimationFrame(() => field.current?.focus({ preventScroll: true }))
    return () => cancelAnimationFrame(frame)
  }, [])
  return (
    <>
      <div className="findStrip">
        <Search aria-hidden />
        <input
          type="search"
          ref={field}
          aria-label={label}
          value={value}
          placeholder={placeholder}
          autoComplete="off"
          autoCapitalize="none"
          onChange={(e) => {
            change(e.target.value)
            move(0)
            choose('')
            results.current?.scrollTo(0, 0)
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229 || !items.length) return
            if (e.key === 'Enter') {
              e.preventDefault()
              if (!e.repeat) items[index].run()
            } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              const next = (index + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
              move(next)
              results.current?.querySelectorAll('button')[next]?.scrollIntoView({ block: 'nearest' })
            }
          }}
        />
        {value && (
          <button
            className="findClear"
            onClick={clear}
            aria-label={english ? 'Clear search' : '검색어 지우기'}
          >
            <X />
          </button>
        )}
      </div>
      {groups.length > 1 && (
        <div className="findScopes" role="group" aria-label={english ? 'Search in' : '검색 범위'}>
          {['', ...groups].map((key) => (
            <button key={key} onClick={() => scope(key)} aria-pressed={active === key}>
              {key || (english ? 'All' : '전체')}{' '}
              <span>{(key ? all.filter((x) => x.group === key) : all).length}</span>
            </button>
          ))}
        </div>
      )}
      <div className="commandItems" ref={results}>
        {items.map((item, i) => (
          <div key={item.id}>
            {!active && item.group && items[i - 1]?.group !== item.group && <h4>{item.group}</h4>}
            <button
              type="button"
              className="ds-result"
              onClick={item.run}
              data-current={i === index}
              onFocus={() => move(i)}
              onPointerMove={(e) => {
                if (e.pointerType === 'mouse' && i !== index) move(i)
              }}
            >
              {item.content}
            </button>
          </div>
        ))}
      </div>
      {!items.length && (
        <div className="nothingFound">
          <p>{english ? 'No results.' : '검색 결과가 없습니다.'}</p>
          <button onClick={clear}>{english ? 'Clear and start again' : '전체 목록으로 돌아가기'}</button>
        </div>
      )}
      <span role="status" className="commandReadout">
        {items.length
          ? [items[index].name, index + 1 + '/' + items.length].join(', ')
          : english
            ? 'No results.'
            : '검색 결과가 없습니다.'}
      </span>
      <div className="commandHint" aria-hidden="true">
        <span>
          <ArrowDownUp />
          {english ? 'Move' : '이동'}
        </span>
        <span>
          <CornerDownLeft />
          {english ? 'Open' : '열기'}
        </span>
        <span>Esc {english ? 'Close' : '닫기'}</span>
      </div>
    </>
  )
}
