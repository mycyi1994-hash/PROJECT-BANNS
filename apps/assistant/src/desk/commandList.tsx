'use client'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowDownUp, CornerDownLeft } from 'lucide-react'

// Keep focus and the IME composition in the input. Tab still visits the actual buttons.
export function CommandList({
  value,
  change,
  label,
  placeholder,
  items,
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
  const index = Math.min(cursor, items.length - 1)
  const field = useRef<HTMLInputElement>(null)
  const results = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const frame = requestAnimationFrame(() => field.current?.focus({ preventScroll: true }))
    return () => cancelAnimationFrame(frame)
  }, [])
  return (
    <>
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
      <div className="commandItems" ref={results}>
        {items.map((item, i) => (
          <div key={item.id}>
            {item.group && items[i - 1]?.group !== item.group && <h4>{item.group}</h4>}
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
        {!items.length && <p className="hint">{english ? 'No results.' : '검색 결과가 없습니다.'}</p>}
      </div>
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
