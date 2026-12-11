import { useEffect, useRef, useState } from "react";
import type { Approval, CalendarItem, Msg } from "./data";
import {
  IconCheck,
  IconCopy,
  IconFinger,
  IconMore,
  IconRefresh,
  IconShare,
  IconShield,
  IconSpeaker,
  IconThumbDown,
  IconThumbUp,
  IconWave,
  IconX,
} from "./icons";

type Props = {
  messages: Msg[];
  streamingId: string | null;
  speakingId: string | null;
  onSpeak: (m: Msg) => void;
  onCopy: (m: Msg) => void;
  onRetry: (m: Msg) => void;
  onDecide: (id: string, s: "approved" | "objected") => void;
  onFeedback: (good: boolean) => void;
};

export function Thread(p: Props) {
  const end = useRef<HTMLDivElement>(null);
  const last = p.messages[p.messages.length - 1];
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [p.messages.length, last?.text.length, last?.approval, last?.calendar]);

  return (
    <div className="thread">
      {p.messages.map((m) =>
        m.role === "user" ? (
          <div key={m.id} className="msg-user">
            <div className="bubble">
              {m.voice && <IconWave size={14} />}
              {m.text}
            </div>
          </div>
        ) : (
          <Assistant key={m.id} m={m} {...p} />
        ),
      )}
      <div ref={end} />
    </div>
  );
}

function Assistant({ m, streamingId, speakingId, onSpeak, onCopy, onRetry, onDecide, onFeedback }: Props & { m: Msg }) {
  const streaming = streamingId === m.id;
  const [vote, setVote] = useState<0 | 1 | -1>(0);
  const thinking = streaming && !m.text;
  return (
    <article className="msg-ai">
      {thinking ? (
        <div className="thinking">
          <span className="dot" />
          <span className="dot" />
          <span className="dot" />
          <span className="thinking-label">{m.mode === "전문가" ? "깊게 생각하는 중" : "생각하는 중"}</span>
        </div>
      ) : (
        <Rich text={m.text} caret={streaming} />
      )}
      {m.calendar && <Calendar items={m.calendar} />}
      {m.approval && <ApprovalCard a={m.approval} onDecide={(s) => onDecide(m.id, s)} />}
      {!streaming && m.text && (
        <div className="msg-actions">
          <button aria-label="복사" onClick={() => onCopy(m)}>
            <IconCopy size={17} />
          </button>
          <button aria-label="공유" onClick={() => onCopy(m)}>
            <IconShare size={17} />
          </button>
          <button
            aria-label="좋아요"
            className={vote === 1 ? "is-on" : ""}
            onClick={() => {
              setVote(1);
              onFeedback(true);
            }}
          >
            <IconThumbUp size={17} />
          </button>
          <button
            aria-label="싫어요"
            className={vote === -1 ? "is-on" : ""}
            onClick={() => {
              setVote(-1);
              onFeedback(false);
            }}
          >
            <IconThumbDown size={17} />
          </button>
          <button aria-label="읽어주기" className={speakingId === m.id ? "is-on" : ""} onClick={() => onSpeak(m)}>
            <IconSpeaker size={17} />
          </button>
          <button aria-label="다시 생성" onClick={() => onRetry(m)}>
            <IconRefresh size={17} />
          </button>
          <button aria-label="더보기">
            <IconMore size={17} />
          </button>
          {m.mode && (
            <span className="msg-meta">
              {m.mode} · {m.seconds}s
            </span>
          )}
        </div>
      )}
    </article>
  );
}

function Rich({ text, caret }: { text: string; caret: boolean }) {
  const blocks = text.split("\n\n");
  return (
    <div className="rich">
      {blocks.map((b, i) => {
        const lines = b.split("\n");
        const isLast = i === blocks.length - 1;
        return (
          <div key={i}>
            {lines.map((l, j) => {
              const end = isLast && j === lines.length - 1 && caret ? <span className="caret" /> : null;
              if (l.startsWith("## "))
                return (
                  <h3 key={j}>
                    {l.slice(3)}
                    {end}
                  </h3>
                );
              if (l.startsWith("- "))
                return (
                  <ul key={j}>
                    <li>
                      {l.slice(2)}
                      {end}
                    </li>
                  </ul>
                );
              return (
                <p key={j}>
                  {l}
                  {end}
                </p>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

function Calendar({ items }: { items: CalendarItem[] }) {
  return (
    <div className="card calendar">
      <div className="card-head">
        <span>오늘 밤 경제 일정</span>
        <span className="muted">한국 시간</span>
      </div>
      <ul>
        {items.map((it) => (
          <li key={it.title}>
            <span className="cal-time">{it.time}</span>
            <div>
              <div className="cal-title">
                {it.title}
                <span className="stars" aria-label={`중요도 ${it.level}`}>
                  {"★".repeat(it.level)}
                  <span className="stars-off">{"★".repeat(3 - it.level)}</span>
                </span>
              </div>
              <div className="cal-note">{it.note}</div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ApprovalCard({ a, onDecide }: { a: Approval; onDecide: (s: "approved" | "objected") => void }) {
  const [holding, setHolding] = useState(false);
  const holdTimer = useRef<number | null>(null);

  const startHold = () => {
    setHolding(true);
    holdTimer.current = window.setTimeout(() => {
      setHolding(false);
      onDecide("approved");
    }, 900);
  };
  const cancelHold = () => {
    setHolding(false);
    if (holdTimer.current) window.clearTimeout(holdTimer.current);
  };

  return (
    <div className={`card approval is-${a.status}`}>
      <div className="card-head">
        <span className="approval-title">
          <IconShield size={18} /> {a.title}
        </span>
        <span className={`pill pill-${a.status}`}>
          {a.status === "pending" ? "승인 대기" : a.status === "approved" ? "실행됨" : "취소됨"}
        </span>
      </div>
      <dl>
        {a.rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <p className="approval-reason">{a.reason}</p>
      {a.status === "pending" ? (
        <div className="approval-actions">
          <button className="btn-ghost" onClick={() => onDecide("objected")}>
            <IconX size={18} /> 취소
          </button>
          <button
            className={`btn-dark hold${holding ? " is-holding" : ""}`}
            onPointerDown={startHold}
            onPointerUp={cancelHold}
            onPointerLeave={cancelHold}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") onDecide("approved");
            }}
          >
            <span className="hold-fill" />
            <IconFinger size={18} /> 길게 눌러 승인
          </button>
        </div>
      ) : (
        <div className="approval-done">
          {a.status === "approved" ? <IconCheck size={16} /> : <IconX size={16} />}
          {a.status === "approved" ? "서명 기록이 감사 로그에 남았어요" : "아무것도 실행되지 않았어요"}
        </div>
      )}
    </div>
  );
}
