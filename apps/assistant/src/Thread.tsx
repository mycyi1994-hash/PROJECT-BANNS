import { OrderCard } from "./Wallet";
import { Chart } from "./Chart";
import { useEffect, useRef, useState } from "react";
import { WatchCard } from "./NightLink";
import { copyAnd } from "./clipboard";
import { useApp } from "./app-context";
import { PortfolioCard, PositionCard, QuoteCard } from "./cards";
import {
  IconAlert,
  IconArrowUp,
  IconCheck,
  IconChevron,
  IconChevronRight,
  IconCopy,
  IconRefresh,
  IconShield,
  IconShieldX,
  IconSnow,
  IconSpeaker,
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
  opening?: string;
  messages: Msg[];
  streamingId: string | null;
  speakingId: string | null;
  onSpeak: (m: Msg) => void;
  onPlan?: (text: string) => void;
  /** Keeps the offered sentence as a principle, or drops the offer. */
  onOffer?: (m: Msg, keep: boolean) => void;
  onRetry: (m: Msg) => void;
  onApprove: (msgId: string, card: number) => void;
  onObject: (msgId: string, card: number) => void;
  onAsk: (q: string) => void;
};

/** A 42-character address breaks mid-word in a bubble; show its two ends and keep the rest in the tooltip. */
function shortAddresses(text: string) {
  return text.split(/(0x[0-9a-fA-F]{40})/).map((x, i) =>
    i % 2 ? (
      <span key={i} className="addr" title={x}>
        {x.slice(0, 6)}…{x.slice(-4)}
      </span>
    ) : (
      x
    ),
  );
}

export function Thread(p: Props) {
  const end = useRef<HTMLDivElement>(null);
  const last = p.messages[p.messages.length - 1];
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [p.messages.length, last?.text.length, last?.cards?.length, last?.offer, p.streamingId]);

  return (
    <div className="thread" role="log" aria-live="polite" aria-label={t("대화", "Conversation")}>
      {p.messages.map((m) =>
        m.role === "user" ? (
          <div key={m.id} className="msg-user">
            <div className="bubble">
              {m.voice && <IconWave size={14} />}
              <span>{shortAddresses(m === p.messages[0] && p.opening ? p.opening : m.text)}</span>
            </div>
            {m === p.messages[0] && p.opening && p.opening !== m.text && (
              <details className="review-input">
                <summary>{t("검토 요청 원문", "Original request")}</summary>
                <div>{shortAddresses(m.text)}</div>
              </details>
            )}
          </div>
        ) : (
          <Assistant key={m.id} m={m} isLast={m.id === last?.id} {...p} />
        ),
      )}
      <div ref={end} />
    </div>
  );
}

function Thinking({ expert }: { expert: boolean }) {
  const [slow, show] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => show(true), 12000);
    return () => clearTimeout(id);
  }, []);
  return <div className="thinking">
    <span className="dot"/><span className="dot"/><span className="dot"/>
    <span className="thinking-label">{slow ? t("답변을 만드는 데 시간이 걸리고 있어요.", "The response is taking longer than usual.") :
      expert ? t("깊게 생각하는 중", "Thinking it through") : t("생각하는 중", "Thinking")}</span>
  </div>;
}

/** What was changed for them, in words. Looking something up is not worth a line. */
const DID: Record<string, [string, string]> = {
  create_task: ["예약했어요", "Scheduled"], cancel_task: ["예약을 취소했어요", "Canceled"], propose_rules: ["규칙 초안을 만들었어요", "Rule drafted"],
  transfer_to_own: ["송금했어요", "Transferred"], spot_order: ["현물을 샀어요", "Bought"],
};
const did = (m: Msg) => (m.actions ?? []).flatMap((a) => {
  const [tool, state] = a.split(" · ");
  if (!DID[tool]) return [];
  return [state === "done" ? t(...DID[tool]) : t("요청을 막았어요", "Request stopped")];
});

function Assistant({ m, opening, streamingId, speakingId, onSpeak, onRetry, onApprove, onObject, onAsk, isLast, messages, onPlan, onOffer }: Props & { m: Msg; isLast: boolean }) {
  const streaming = streamingId === m.id;
  const thinking = streaming && !m.text;
  // Nothing to show and nothing on the way: the answer failed, or was stopped before its first word.
  const lost = !streaming && !m.text && !m.cards?.length;
  return (
    <article className="msg-ai">
      {lost ? (
        <div className="msg-lost">
          <span>{m.failed ? t("답을 못 받았어요", "No answer came back") : t("멈췄어요", "Stopped")}</span>
          <button className="btn small" onClick={() => onRetry(m)}>
            <IconRefresh size={15} />
            {t("다시 시도", "Try again")}
          </button>
        </div>
      ) : thinking ? (
        <Thinking expert={m.mode === "expert"}/>
      ) : (
        <Rich text={m.text} caret={streaming} onAsk={streaming ? undefined : onAsk} />
      )}
      {m.cards?.map((c, i) => (
        <CardView key={i} card={c} onApprove={() => onApprove(m.id, i)} onObject={() => onObject(m.id, i)} />
      ))}
      {!streaming && m.offer && onOffer && <div className="offer">
        <q>{m.offer}</q>
        <button className="btn small is-yellow" onClick={() => onOffer(m, true)}>{t("기준으로 남기기", "Keep it")}</button>
        <button className="btn small is-ghost" onClick={() => onOffer(m, false)}>{t("괜찮아요", "Not now")}</button>
      </div>}
      {!!did(m).length && <p className="reply-did">{did(m).join(" · ")}</p>}
      {!streaming && m.text && isLast && (
        <div className="msg-actions">
          <button aria-label={t("읽어주기", "Read aloud")} className={speakingId === m.id ? "is-on" : ""} onClick={() => onSpeak(m)}>
            <IconSpeaker size={17} />
          </button>
          {onPlan && !m.cards?.length && <button className="log-it" onClick={() => onPlan(opening ?? messages.find(x => x.role === "user")?.text ?? "")}>
            {t("판단 기록", "Log a decision")}
          </button>}
        </div>
      )}
    </article>
  );
}

function CardView({ card, onApprove, onObject }: { card: Card; onApprove: () => void; onObject: () => void }) {
  const s = useStore();
  switch (card.type) {
    case "watch":
      return <WatchCard rule={card.rule} />;
    case "calendar":
      return <Calendar items={card.items} />;
    case "approval":
      return <ApprovalCard a={card.approval} onApprove={onApprove} onObject={onObject} />;
    case "blocked":
      return <BlockedCard b={card.blocked} />;
    case "chart":
      return <Chart symbol={card.symbol} interval={card.interval} level={card.level} levels={card.levels} />;
    case "order":
      return <OrderCard order={card.order} words={card.words} />;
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
      return OFFERED.has(card.to) ? <LinkCard to={card.to} title={tx(card.title)} /> : null;
    case "position": {
      const p = s.positions.find((x) => x.id === card.positionId);
      return p ? <PositionCard position={p} /> : <div className="card card-note">{t("정리된 포지션", "Position closed")}</div>;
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
      <ul>
        {items.map((it) => (
          <li key={tx(it.title)}>
            <span className="cal-time">{it.time}</span>
            <div>
              <div className="cal-title">
                {tx(it.title)}
                <Stars level={it.level} />
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Screens a card may lead to. The ones that ran on sample figures are not offered any more. */
const OFFERED = new Set<LinkTarget>(["settings", "today", "connect"]);

function LinkCard({ to, title }: { to: LinkTarget; title: string }) {
  const { go } = useApp();
  return (
    <button className="card link-card" onClick={() => go(to)}>
      <b>{title}</b>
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
    <dl className="preview">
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
  );
}

/** The one line that says what is being signed: what leaves, and where it goes. */
function headline(a: Approval) {
  const v = (i: number) =>
    tx(a.rows[i]?.[1] ?? "")
      .replace(/\s*\(.*\)$/, "")
      .replace(/^(약|About)\s/, "");
  const e = a.effect;
  if (e.kind === "send") return `${v(1)} → ${v(0)}`;
  if (e.kind === "swap" || (e.kind === "rule" && e.rule.kind === "daily-limit")) return `${v(0)} → ${v(1)}`;
  if (e.kind === "margin") return `${v(0)} · +${v(1)}`;
  if (e.kind === "close" || e.kind === "revoke") return `${v(0)} · ${v(1)}`;
  return v(0);
}

function More({ children }: { children: React.ReactNode }) {
  return (
    <details className="more">
      <summary>
        <span>{t("자세히", "Details")}</span>
        <IconChevron size={15} />
      </summary>
      {children}
    </details>
  );
}

function ApprovalCard({ a, onApprove, onObject }: { a: Approval; onApprove: () => void; onObject: () => void }) {
  const { toast } = useApp();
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
        <b className="approval-line">{headline(a)}</b>
      </div>
    );
  }
  return (
    <div className={`card approval is-${a.status}${running ? " is-running" : ""}`}>
      <div className="card-head">
        <span className="approval-title">
          <IconShield size={18} /> {tx(a.title)}
        </span>
        {a.status === "objected" && <span className="pill pill-objected">{t("취소됨", "Cancelled")}</span>}
      </div>
      {a.warning && a.status === "pending" && (
        <p className="approval-warning">
          <IconAlert size={16} /> <span>{tx(a.warning)}</span>
        </p>
      )}
      <b className="approval-line">{headline(a)}</b>
      {a.status === "pending" && !running && s.vault.paused && a.effect.kind !== "freeze" && (
        <div className="approval-done is-frozen">
          <IconSnow size={16} /> {t("금고 정지됨", "Vault frozen")}
        </div>
      )}
      {a.status === "pending" && !running && !(s.vault.paused && a.effect.kind !== "freeze") && (
        <>
          <More>
            <dl>
              {a.rows.map(([k, v]) => (
                <div key={tx(k)}>
                  <dt>{tx(k)}</dt>
                  <dd>{tx(v)}</dd>
                </div>
              ))}
            </dl>
            <Preview effect={a.effect} />
            {a.checks && (
              <ul className="approval-checks">
                {a.checks.map((c) => (
                  <li key={tx(c)}>
                    <IconCheck size={14} /> {tx(c)}
                  </li>
                ))}
              </ul>
            )}
          </More>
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
                      copyAnd(a.receipt!.hash, toast);
                    }}
                  >
                    {short(a.receipt.hash, 8, 6)} <IconCopy size={13} />
                  </button>
                </dd>
              </div>
            </dl>
          )}
        </div>
      )}
    </div>
  );
}

export function BlockedCard({ b }: { b: Blocked }) {
  const s = useStore();
  const left = b.until ? b.until - s.now : 0;
  return (
    <div className="card blocked">
      <div className="blocked-head">
        <span className="blocked-icon">
          <IconShieldX size={20} />
        </span>
        <b>{tx(b.title)}</b>
        {b.until && left > 0 && <span className="blocked-timer">{mmss(left)}</span>}
      </div>
      <b className="approval-line">{tx(b.rule)}</b>
      <More>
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
      </More>
    </div>
  );
}
