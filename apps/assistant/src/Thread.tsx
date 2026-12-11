import { useEffect, useRef, useState } from "react";
import { useApp } from "./app-context";
import { PortfolioCard, PositionCard, QuoteCard } from "./cards";
import {
  IconAlert,
  IconArrowUp,
  IconBolt,
  IconCheck,
  IconChevron,
  IconChevronRight,
  IconClock,
  IconCopy,
  IconRefresh,
  IconShare,
  IconShield,
  IconShieldX,
  IconSnow,
  IconSpeaker,
  IconThumbDown,
  IconThumbUp,
  IconWave,
  IconX,
} from "./icons";
import { GLOSSARY, markTerms, type Term } from "./glossary";
import { WhatIf } from "./WhatIf";
import { getLang, mmss, num, t, tx, usd } from "./i18n";
import { liqDistance, liqPrice, pnl, short, type Approval, type Blocked, type CalendarItem, type Card, type LinkTarget, type Msg } from "./model";
import { useStore } from "./store";
import { HoldButton, Sheet, SheetHead, Stars } from "./ui";

type Props = {
  messages: Msg[];
  streamingId: string | null;
  speakingId: string | null;
  onSpeak: (m: Msg) => void;
  onCopy: (m: Msg) => void;
  onRetry: (m: Msg) => void;
  onApprove: (msgId: string, card: number) => void;
  onObject: (msgId: string, card: number) => void;
  onFeedback: (good: boolean) => void;
  onAsk: (q: string) => void;
};

export function Thread(p: Props) {
  const end = useRef<HTMLDivElement>(null);
  const last = p.messages[p.messages.length - 1];
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [p.messages.length, last?.text.length, last?.cards?.length]);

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
          <Assistant key={m.id} m={m} isLast={m.id === last?.id} {...p} />
        ),
      )}
      <div ref={end} />
    </div>
  );
}

function Assistant({ m, streamingId, speakingId, onSpeak, onCopy, onRetry, onApprove, onObject, onFeedback, onAsk, isLast }: Props & { m: Msg; isLast: boolean }) {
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
          <span className="thinking-label">{m.mode === "expert" ? t("깊게 생각하는 중", "Thinking it through") : t("생각하는 중", "Thinking")}</span>
        </div>
      ) : (
        <Rich text={m.text} caret={streaming} onAsk={streaming ? undefined : onAsk} />
      )}
      {m.cards?.map((c, i) => (
        <CardView key={i} card={c} onApprove={() => onApprove(m.id, i)} onObject={() => onObject(m.id, i)} />
      ))}
      {!streaming && m.text && isLast && (
        <div className="msg-actions">
          <button aria-label={t("복사", "Copy")} onClick={() => onCopy(m)}>
            <IconCopy size={17} />
          </button>
          <button aria-label={t("공유", "Share")} onClick={() => onCopy(m)}>
            <IconShare size={17} />
          </button>
          <button
            aria-label={t("좋아요", "Good answer")}
            className={vote === 1 ? "is-on" : ""}
            onClick={() => {
              setVote(1);
              onFeedback(true);
            }}
          >
            <IconThumbUp size={17} />
          </button>
          <button
            aria-label={t("싫어요", "Bad answer")}
            className={vote === -1 ? "is-on" : ""}
            onClick={() => {
              setVote(-1);
              onFeedback(false);
            }}
          >
            <IconThumbDown size={17} />
          </button>
          <button aria-label={t("읽어주기", "Read aloud")} className={speakingId === m.id ? "is-on" : ""} onClick={() => onSpeak(m)}>
            <IconSpeaker size={17} />
          </button>
          <button aria-label={t("다시 생성", "Regenerate")} onClick={() => onRetry(m)}>
            <IconRefresh size={17} />
          </button>
          {m.mode && (
            <span className="msg-meta">
              {m.mode === "expert" ? t("전문가", "Expert") : t("빠름", "Fast")} · {m.seconds}s
            </span>
          )}
        </div>
      )}
    </article>
  );
}

function CardView({ card, onApprove, onObject }: { card: Card; onApprove: () => void; onObject: () => void }) {
  const s = useStore();
  switch (card.type) {
    case "calendar":
      return <Calendar items={card.items} />;
    case "approval":
      return <ApprovalCard a={card.approval} onApprove={onApprove} onObject={onObject} />;
    case "blocked":
      return <BlockedCard b={card.blocked} />;
    case "quote":
      return <QuoteCard token={card.token} />;
    case "portfolio":
      return <PortfolioCard />;
    case "whatif":
      return (
        <div className="card">
          <WhatIf move={card.move} scope={card.scope} />
        </div>
      );
    case "link":
      return <LinkCard to={card.to} title={tx(card.title)} sub={card.sub ? tx(card.sub) : undefined} />;
    case "position": {
      const p = s.positions.find((x) => x.id === card.positionId);
      return p ? <PositionCard position={p} /> : <div className="card card-note">{t("이 포지션은 정리됐어요.", "This position has been closed.")}</div>;
    }
  }
}

/** Bold the figures in a line: counts, percentages, prices. */
function Figures({ text }: { text: string }) {
  const parts = text.split(/(-?\$?\d[\d,.]*\s?(?:%|건|배|분|시간|달러|USDC|×)?)/g);
  return <>{parts.map((p, i) => (i % 2 ? <b key={i} className="fig">{p}</b> : p))}</>;
}

type Block = { kind: "p" | "h" | "list" | "actions"; lines: string[] };

function toBlocks(text: string): Block[] {
  const out: Block[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) {
      out.push({ kind: "p", lines: [] });
      continue;
    }
    const kind: Block["kind"] = line.startsWith("## ") ? "h" : line.startsWith("-> ") ? "actions" : line.startsWith("- ") ? "list" : "p";
    const body = kind === "h" || kind === "actions" ? line.slice(3) : kind === "list" ? line.slice(2) : line;
    const last = out[out.length - 1];
    if (last && last.kind === kind && (kind === "list" || kind === "actions")) last.lines.push(body);
    else out.push({ kind, lines: [body] });
  }
  return out.filter((b) => b.lines.length);
}

function Rich({ text, caret, onAsk }: { text: string; caret: boolean; onAsk?: (q: string) => void }) {
  const { explain } = useApp();
  const [term, setTerm] = useState<Term | null>(null);
  const blocks = toBlocks(text);
  const end = caret ? <span className="caret" /> : null;
  // The answer to "what is X" already explains X, so do not underline it there.
  const seen = new Set<string>();
  const own = GLOSSARY.find((g) => text.startsWith(tx(g.short)));
  if (own) seen.add(own.id);
  const marked = (line: string) =>
    !explain || caret
      ? line
      : markTerms(line, getLang() === "ko" ? 0 : 1, seen).map((part, k) =>
          typeof part === "string" ? (
            part
          ) : (
            <button key={k} className="term" onClick={() => setTerm(part.term)}>
              {part.word}
            </button>
          ),
        );
  return (
    <div className="rich">
      {term && (
        <Sheet label={tx(term.term)} onClose={() => setTerm(null)}>
          <SheetHead title={tx(term.term)} onClose={() => setTerm(null)} />
          <p className="term-short">{tx(term.short)}</p>
          <ul className="list term-points">
            {term.points.map((pt) => (
              <li key={tx(pt)}>{tx(pt)}</li>
            ))}
          </ul>
          {onAsk && (
            <button
              className="btn is-soft wide"
              onClick={() => {
                const q = term.next ? tx(term.next) : t(`${tx(term.term)} 더 자세히 알려줘`, `Tell me more about ${tx(term.term).toLowerCase()}`);
                setTerm(null);
                onAsk(q);
              }}
            >
              {term.next ? tx(term.next) : t("더 자세히 물어보기", "Ask for more")}
            </button>
          )}
        </Sheet>
      )}
      {blocks.map((b, i) => {
        const tail = i === blocks.length - 1 ? end : null;
        if (b.kind === "h")
          return (
            <h3 key={i}>
              {b.lines[0]}
              {tail}
            </h3>
          );
        if (b.kind === "list")
          return (
            <ul key={i} className="list">
              {b.lines.map((l, j) => (
                <li key={j}>
                  <Figures text={l} />
                  {j === b.lines.length - 1 && tail}
                </li>
              ))}
            </ul>
          );
        if (b.kind === "actions")
          return (
            <div key={i} className="actions">
              {b.lines.map((l, j) => (
                <button key={j} className="action-row" disabled={!onAsk} onClick={() => onAsk?.(l)}>
                  <span>{l}</span>
                  <IconArrowUp size={16} className="action-arrow" />
                </button>
              ))}
              {tail}
            </div>
          );
        return (
          <p key={i}>
            {marked(b.lines[0])}
            {tail}
          </p>
        );
      })}
    </div>
  );
}

function Calendar({ items }: { items: CalendarItem[] }) {
  return (
    <div className="card calendar">
      <div className="card-head">
        <span>{t("오늘 밤 경제 일정", "Tonight on the calendar")}</span>
        <span className="muted">{t("한국 시간", "KST")}</span>
      </div>
      <ul>
        {items.map((it) => (
          <li key={tx(it.title)}>
            <span className="cal-time">{it.time}</span>
            <div>
              <div className="cal-title">
                {tx(it.title)}
                <Stars level={it.level} />
              </div>
              <div className="cal-note">{tx(it.note)}</div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function LinkCard({ to, title, sub }: { to: LinkTarget; title: string; sub?: string }) {
  const { go } = useApp();
  return (
    <button className="card link-card" onClick={() => go(to)}>
      <span>
        <b>{title}</b>
        {sub && <small>{sub}</small>}
      </span>
      <IconChevronRight size={18} />
    </button>
  );
}

/** What signing would change, worked out before the signature: balances, the daily limit, the liquidation price. */
function Preview({ effect }: { effect: Approval["effect"] }) {
  const s = useStore();
  const rows: [string, string, string][] = [];
  const amount = (n: number, token: string) => `${num(n, n >= 100 || Number.isInteger(n) ? 0 : n >= 1 ? 2 : 4)} ${token}`;
  if (effect.kind === "send") {
    const bal = s.balance(effect.token);
    const cost = Math.round(effect.amount * s.price(effect.token));
    rows.push([t(`${effect.token} 잔고`, `${effect.token} balance`), amount(bal, effect.token), amount(Math.max(0, bal - effect.amount), effect.token)]);
    rows.push([t("오늘 남은 한도", "Left today"), `${num(s.remaining)} USDC`, `${num(Math.max(0, s.remaining - cost))} USDC`]);
  } else if (effect.kind === "swap") {
    rows.push([t(`${effect.from} 잔고`, `${effect.from} balance`), amount(s.balance(effect.from), effect.from), amount(Math.max(0, s.balance(effect.from) - effect.amountIn), effect.from)]);
    rows.push([t(`${effect.to} 잔고`, `${effect.to} balance`), amount(s.balance(effect.to), effect.to), amount(s.balance(effect.to) + effect.amountOut, effect.to)]);
  } else if (effect.kind === "margin") {
    const p = s.positions.find((x) => x.id === effect.positionId);
    if (p) {
      const next = { ...p, margin: p.margin + effect.amount };
      const mark = s.price(p.symbol);
      rows.push([t("청산가", "Liquidation price"), usd(liqPrice(p), 0), usd(liqPrice(next), 0)]);
      rows.push([t("청산까지", "Distance to liquidation"), `${liqDistance(p, mark).toFixed(1)}%`, `${liqDistance(next, mark).toFixed(1)}%`]);
      rows.push([t("USDC 잔고", "USDC balance"), amount(s.balance("USDC"), "USDC"), amount(Math.max(0, s.balance("USDC") - effect.amount), "USDC")]);
    }
  } else if (effect.kind === "close") {
    const p = s.positions.find((x) => x.id === effect.positionId);
    if (p) {
      const freed = (p.margin + pnl(p, s.price(p.symbol))) * effect.fraction;
      rows.push([t("포지션 크기", "Position size"), amount(p.size, p.symbol), amount(p.size * (1 - effect.fraction), p.symbol)]);
      rows.push([t("USDC 잔고", "USDC balance"), amount(s.balance("USDC"), "USDC"), amount(s.balance("USDC") + freed, "USDC")]);
    }
  }
  if (!rows.length) return null;
  return (
    <details className="preview">
      <summary>
        <IconBolt size={14} />
        <span>{t("서명 전에 미리 실행해 봤어요", "Simulated before you sign")}</span>
        <IconChevron size={15} />
      </summary>
      <dl>
        {rows.map(([label, before, after]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              <s>{before}</s>
              <b>{after}</b>
            </dd>
          </div>
        ))}
      </dl>
      <p>{t("지금 잔고와 규칙으로 계산한 결과예요. 서명한 내용과 다르게 실행되면 금고가 거절해요.", "Worked out from your current balances and rules. If what runs differs from what you sign, the vault refuses it.")}</p>
    </details>
  );
}

function ApprovalCard({ a, onApprove, onObject }: { a: Approval; onApprove: () => void; onObject: () => void }) {
  const { go, toast } = useApp();
  const s = useStore();
  // -1: waiting for the hold. 0..2: the three steps running. 3: done.
  const [step, setStep] = useState(-1);
  const steps = [t("기기 키로 서명", "Signed with your device key"), t("금고가 규칙 확인", "Vault checks your rules"), t("BNB Chain에 기록", "Recorded on BNB Chain")];

  useEffect(() => {
    if (step < 0 || step > 2) return;
    const id = window.setTimeout(() => {
      if (step === 2) onApprove();
      setStep(step + 1);
    }, 620);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  const running = step >= 0 && a.status === "pending";
  const left = a.expiresAt ? a.expiresAt - s.now : Infinity;
  const expired = a.status === "pending" && !running && left <= 0;
  if (expired) {
    return (
      <div className="card approval is-expired">
        <div className="card-head">
          <span className="approval-title">
            <IconShield size={18} /> {tx(a.title)}
          </span>
          <span className="pill pill-objected">{t("만료됨", "Expired")}</span>
        </div>
        <dl>
          {a.rows.slice(0, 2).map(([k, v]) => (
            <div key={tx(k)}>
              <dt>{tx(k)}</dt>
              <dd>{tx(v)}</dd>
            </div>
          ))}
        </dl>
        <div className="approval-done">
          <IconClock size={16} /> {t("승인 시간이 지나 닫혔어요. 다시 요청하면 새로 확인해요.", "The approval window closed. Ask again and I will re-check everything.")}
        </div>
      </div>
    );
  }
  return (
    <div className={`card approval is-${a.status}${running ? " is-running" : ""}`}>
      <div className="card-head">
        <span className="approval-title">
          <IconShield size={18} /> {tx(a.title)}
        </span>
        <span className={`pill pill-${running ? "running" : a.status}`}>
          {running ? t("실행 중", "Running") : a.status === "pending" ? t("승인 대기", "Needs approval") : a.status === "approved" ? t("실행됨", "Done") : t("취소됨", "Cancelled")}
        </span>
      </div>
      {a.warning && a.status === "pending" && (
        <p className="approval-warning">
          <IconAlert size={16} /> <span>{tx(a.warning)}</span>
        </p>
      )}
      <dl>
        {a.rows.map(([k, v]) => (
          <div key={tx(k)}>
            <dt>{tx(k)}</dt>
            <dd>{tx(v)}</dd>
          </div>
        ))}
      </dl>
      {a.status === "pending" && !running && s.vault.paused && a.effect.kind !== "freeze" && (
        <div className="approval-done is-frozen">
          <IconSnow size={16} /> {t("금고가 정지돼 있어요. 정지를 풀어야 승인할 수 있어요.", "The vault is frozen. Lift the freeze to approve this.")}
        </div>
      )}
      {a.status === "pending" && !running && !(s.vault.paused && a.effect.kind !== "freeze") && (
        <>
          {a.checks && (
            <ul className="approval-checks">
              {a.checks.map((c) => (
                <li key={tx(c)}>
                  <IconCheck size={14} /> {tx(c)}
                </li>
              ))}
            </ul>
          )}
          <Preview effect={a.effect} />
          <p className="approval-reason">{tx(a.reason)}</p>
          {left < Infinity && (
            <p className={`approval-expiry${left < 60_000 ? " is-soon" : ""}`}>
              <IconClock size={13} /> {t(`${mmss(left)} 안에 승인해야 해요`, `Approve within ${mmss(left)}`)}
            </p>
          )}
          <div className="approval-actions">
            <button className="btn is-ghost" onClick={onObject}>
              <IconX size={18} /> {t("취소", "Cancel")}
            </button>
            <HoldButton label={a.cta ? tx(a.cta) : t("길게 눌러 승인", "Hold to approve")} onDone={() => setStep(0)} />
          </div>
        </>
      )}
      {running && (
        <ol className="approval-steps">
          {steps.map((label, i) => (
            <li key={label} className={i < step ? "is-done" : i === step ? "is-now" : ""}>
              <i>{i < step ? <IconCheck size={13} /> : null}</i>
              {label}
            </li>
          ))}
        </ol>
      )}
      {a.status === "approved" && (
        <div className="receipt">
          <div className="receipt-head">
            <IconCheck size={16} /> <span>{tx(a.done)}</span>
          </div>
          {a.receipt && (
            <dl>
              <div>
                <dt>{t("거래 해시", "Tx hash")}</dt>
                <dd>
                  <button
                    className="mono-link"
                    onClick={() => {
                      navigator.clipboard?.writeText(a.receipt!.hash).catch(() => {});
                      toast(t("해시를 복사했어요", "Hash copied"));
                    }}
                  >
                    {short(a.receipt.hash, 8, 6)} <IconCopy size={13} />
                  </button>
                </dd>
              </div>
              <div>
                <dt>{t("블록", "Block")}</dt>
                <dd>#{num(a.receipt.block)}</dd>
              </div>
              <div>
                <dt>{t("수수료", "Fee")}</dt>
                <dd>{a.receipt.fee}</dd>
              </div>
            </dl>
          )}
          <button className="card-more" onClick={() => go("activity")}>
            {t("활동 기록에서 보기", "See it in Activity")} <IconChevronRight size={15} />
          </button>
        </div>
      )}
      {a.status === "objected" && (
        <div className="approval-done">
          <IconX size={16} /> {t("아무것도 실행되지 않았어요", "Nothing was executed")}
        </div>
      )}
    </div>
  );
}

export function BlockedCard({ b }: { b: Blocked }) {
  const s = useStore();
  const { go } = useApp();
  const left = b.until ? b.until - s.now : 0;
  return (
    <div className="card blocked">
      <div className="blocked-head">
        <span className="blocked-icon">
          <IconShieldX size={20} />
        </span>
        <div>
          <b>{tx(b.title)}</b>
          <small>{tx(b.rule)}</small>
        </div>
        {b.until && left > 0 ? <span className="blocked-timer">{mmss(left)}</span> : <span className="blocked-zero">{t("이동 0", "0 moved")}</span>}
      </div>
      <dl>
        {b.rows
          .filter(([k]) => !(b.until && /남은|left/i.test(tx(k))))
          .map(([k, v]) => (
            <div key={tx(k)}>
              <dt>{tx(k)}</dt>
              <dd>{tx(v)}</dd>
            </div>
          ))}
      </dl>
      <code className="revert">revert {b.code}()</code>
      <p className="blocked-note">{tx(b.note)}</p>
      <button className="card-more" onClick={() => go("rules")}>
        {t("내 규칙 보기", "See my rules")} <IconChevronRight size={15} />
      </button>
    </div>
  );
}
