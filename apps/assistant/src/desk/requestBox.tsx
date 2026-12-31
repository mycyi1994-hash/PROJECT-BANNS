'use client'
import { useRef, type ReactNode } from 'react'
import { ArrowUp, ChevronDown, UsersRound } from 'lucide-react'
import { DotFace } from './dotFaces'

type Colleague = { id: string; name: string; role: string; face: number }
type Props = {
  people: Colleague[]
  english?: boolean
  recipient: string
  onSelect: (id: string) => void
  accessory?: ReactNode
  draft: string
  write: (value: string) => void
  send: (text: string) => void
  add: () => void
  disabled?: boolean
  confirmChat?: boolean
}

export function RequestBox({
  people,
  english,
  draft,
  write,
  send,
  add,
  disabled,
  recipient: who,
  onSelect: select,
  accessory,
  confirmChat,
}: Props) {
  const t = (ko: string, en: string) => (english ? en : ko)

  const employee = people.find((p) => p.id === who) ?? people[0]
  const input = useRef<HTMLTextAreaElement>(null)
  const max = 1400
  const disabledSubmit = disabled || !draft.trim()
  const action = confirmChat ? t('초안 열기', 'Open draft') : t('보내기', 'Send')
  const hint =
    employee?.id === '0'
      ? t('예: 10 WBNB를 매도하면 얼마나 받나요?', 'How much would I get for selling 10 WBNB?')
      : t('메시지를 입력하세요', 'Write a message')
  const submit = () => {
    if (disabledSubmit || !employee) return
    send(draft.trim())
  }
  return (
    <div className="requestArea">
      <h1>
        {!employee
          ? t('함께 일할 팀원을 추가하세요', 'Add a teammate')
          : t('어떤 거래를 검토할까요?', 'What would you like to review?')}
      </h1>
      {!employee ? (
        <button className="makeTeam" onClick={add}>
          <UsersRound />
          {t('팀 구성하기', 'Set up team')}
        </button>
      ) : (
        <div className="requestBox">
          <textarea
            rows={2}
            ref={input}
            maxLength={max}
            value={draft}
            placeholder={hint}
            onChange={(ev) => write(ev.target.value)}
            aria-label={t('요청 내용', 'Request')}
            onKeyDown={(ev) => {
              if (ev.key !== 'Enter' || ev.shiftKey || ev.nativeEvent.isComposing || ev.keyCode === 229)
                return
              if (!ev.ctrlKey && !ev.metaKey && window.matchMedia('(pointer:coarse)').matches) return
              ev.preventDefault()
              if (!ev.repeat) submit()
            }}
          />
          {draft.length >= max - 80 && (
            <small className="inputCounter" data-limit={draft.length === max} role="status">
              {draft.length} / {max}
            </small>
          )}
          <div className="composeFoot">
            <label className="sendTo">
              <span className="oh-face">
                <DotFace face={employee.face} />
              </span>
              <strong>{employee.name}</strong>
              <span className="specialty">{employee.role}</span>
              <ChevronDown />
              <select
                value={employee.id}
                aria-label={t('요청할 팀원', 'Teammate')}
                onChange={(ev) => {
                  select(ev.target.value)
                  input.current?.focus()
                }}
              >
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · {p.role}
                  </option>
                ))}
              </select>
            </label>
            {accessory}
            <button
              className="requestSend"
              aria-label={action}
              title={action}
              disabled={disabledSubmit}
              onClick={submit}
            >
              <span>{action}</span>
              <ArrowUp />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
