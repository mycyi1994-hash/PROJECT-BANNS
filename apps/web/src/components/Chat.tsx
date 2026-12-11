import { useContext, useEffect, useRef, useState } from "react";
import { type AgentEvent, type Bann, type BannDecision, type Scope, intentHash } from "@banns/core";
import { clock, ruleLabel, shortHex, sigSummary, toolLabel, usdt, vaultLabel } from "../format";
import { LangContext, useT } from "../i18n";

type Ev<T extends AgentEvent["type"]> = Extract<AgentEvent, { type: T }>;

const SCENARIOS = {
  en: [
    { text: "Book dinner Friday in Central with Minji and Jay, and split the bill", label: "Book dinner, split the bill" },
    { text: "Check my inbox and handle anything urgent", label: "Check my inbox" },
    { text: "Cancel subscriptions I don't use", label: "Cancel unused subscriptions" },
    { text: "Buy me a coffee at Cupping Room", label: "Buy me a coffee" },
    { text: "Book Golden Lantern, the sponsored one", label: "Try the sponsored listing" },
  ],
  ko: [
    { text: "금요일에 센트럴에서 민지랑 제이랑 저녁 예약하고 정산해줘", label: "저녁 예약하고 정산" },
    { text: "메일 확인하고 급한 거 처리해줘", label: "메일 확인" },
    { text: "안 쓰는 구독 해지해줘", label: "안 쓰는 구독 해지" },
    { text: "커핑룸에서 커피 사줘", label: "커피 결제" },
    { text: "광고 나온 골든랜턴 예약해줘", label: "광고 리스팅 시험" },
  ],
};

export function Route({ stops, reached, tone, failAt }: { stops: string[]; reached: number; tone: "green" | "amber" | "red" | "blue"; failAt?: number }) {
  return (
    <ol className={`route tone-${tone}`} aria-label={`Route: ${stops.slice(0, reached + 1).join(" → ")}`}>
      {stops.map((s, i) => (
        <li key={s} className={i < reached ? "on" : i === reached ? (failAt === i ? "stop fail" : "stop") : "off"}>
          <span className="dot" />
          <span className="lbl">{s}</span>
        </li>
      ))}
    </ol>
  );
}

function ToolRow({ ev }: { ev: Ev<"tool"> }) {
  const t = useT();
  const lang = useContext(LangContext);
  const label = toolLabel(lang, ev.tool);
  if (ev.kind === "read") {
    const untrusted = (ev.sources ?? []).filter((s) => !s.trusted).length;
    return (
      <div className="tool">
        <div className="tool-head">
          <span className="tool-name">{label}</span>
          <span className={`pill ${ev.state === "running" ? "pill-run" : "pill-read"}`}>{ev.state === "running" ? t("reading") : t("readOnly")}</span>
        </div>
        {ev.summary && (
          <div className="tool-sub">
            {ev.summary}
            {untrusted > 0 && <> · {untrusted} {t("untrustedLabelled")}</>}
          </div>
        )}
      </div>
    );
  }
  const d = ev.decision;
  const stops = [t("rProposed"), t("rCheck"), d?.kind === "bann" ? t("rBann") : t("rPolicy"), t("rDone")];
  let reached = 1;
  let tone: "green" | "amber" | "red" | "blue" = "blue";
  let failAt: number | undefined;
  let pill = t("pChecking");
  if (ev.state === "blocked" && d?.kind === "deny") {
    reached = 1; tone = "red"; failAt = 1; pill = t("pBlocked");
  } else if (ev.state === "blocked") {
    reached = 2; tone = "red"; failAt = 2; pill = t("pRejected");
  } else if (ev.state === "objected") {
    reached = 2; tone = "red"; failAt = 2; pill = t("pObjected");
  } else if (ev.state === "error") {
    reached = 3; tone = "red"; failAt = 3; pill = t("pFailed");
  } else if (ev.state === "done") {
    reached = 3; tone = "green"; pill = d?.kind === "allow" ? (d.lane === "autonomous" ? t("pAuto") : t("pAllowed")) : t("pSigned");
  } else if (d?.kind === "bann") {
    reached = 2; tone = "amber"; pill = t("pWaiting");
  }
  return (
    <div className="tool">
      <div className="tool-head">
        <span className="tool-name">{label}</span>
        <span className={`pill pill-${tone}`}>{pill}</span>
      </div>
      {ev.summary && <div className="tool-sub">{ev.summary}</div>}
      <Route stops={stops} reached={reached} tone={tone} failAt={failAt} />
    </div>
  );
}

function ScopeRows({ scope }: { scope: Scope }) {
  const t = useT();
  const rows: [string, React.ReactNode][] = [];
  if (scope.kind === "pay") {
    rows.push([t("payAtMost"), <b className="num">{usdt(scope.maxAmount)}</b>]);
    rows.push([t("to"), <>{scope.payeeName} <code>{shortHex(scope.payee)}</code></>]);
    rows.push([t("from"), <>{t("yourVault")} ({scope.chainId})</>]);
  } else if (scope.kind === "communicate") {
    rows.push([t("to"), scope.to]);
    rows.push([t("channel"), scope.channel === "a2a" ? t("a2aSigned") : scope.channel]);
    rows.push([t("exactContent"), <code>{shortHex(scope.contentHash)}</code>]);
  } else if (scope.kind === "share") {
    rows.push([t("with"), scope.with]);
    rows.push([t("fields"), scope.fields.join(", ")]);
  } else {
    rows.push([t("with"), scope.counterparty]);
    rows.push([t("reference"), scope.reference]);
  }
  return (
    <dl className="scope">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function useNow(active: boolean) {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

export function BannCard({ ev, onDecide, canDecide }: { ev: Ev<"bann">; onDecide: (b: Bann, d: BannDecision) => void; canDecide: boolean }) {
  const t = useT();
  const { bann, state, approval } = ev;
  const pending = state === "pending" && canDecide;
  const now = useNow(pending);
  const [signing, setSigning] = useState<BannDecision | null>(null);
  const warns = bann.provenance.taint.filter((t) => t.severity === "warn");
  const tone = state === "executed" ? "green" : state === "pending" || state === "approved" ? "amber" : "red";
  const stateText: Record<string, string> = {
    pending: `${t("stPending")} ${clock(bann.expiresAt - now)}`,
    approved: t("stApproved"),
    executed: t("stExecuted"),
    objected: t("stObjected"),
    failed: t("stFailed"),
    expired: t("stExpired"),
  };
  const decide = (d: BannDecision) => {
    setSigning(d);
    onDecide(bann, d);
  };
  return (
    <article className={`bann tone-${tone}`} aria-label={`Bann: ${bann.title}`}>
      <header>
        <span className="bann-kicker">{t("notice")}</span>
        <span className={`risk risk-${bann.risk.level}`}>{t("risk")} · {t(bann.risk.level)}</span>
      </header>
      <h3>{bann.title}</h3>
      <p className="bann-sum">{bann.summary}</p>
      <ScopeRows scope={bann.scope} />
      {warns.length > 0 && (
        <div className="warn">
          {warns.map((w) => (
            <p key={w.arg}>{w.message}</p>
          ))}
        </div>
      )}
      <div className="why">
        <span>{t("why")}</span> {bann.risk.reasons.slice(0, 2).join(" ")}
      </div>
      {bann.provenance.sources.length > 0 && (
        <div className="based">
          <span>{t("basedOn")}</span>
          {bann.provenance.sources.slice(0, 5).map((s) => (
            <em key={s.origin} className="src">
              {s.origin}
            </em>
          ))}
        </div>
      )}
      {pending ? (
        <div className="actions">
          <button className="btn ghost" disabled={signing !== null} onClick={() => decide("objected")}>
            {t("object")}
          </button>
          <button className="btn primary" disabled={signing !== null} onClick={() => decide("approved")}>
            {signing === "approved" ? t("signing") : t("approve")}
          </button>
        </div>
      ) : (
        <div className={`seal tone-${tone}`}>
          <strong>{stateText[state]}</strong>
          {approval && (
            <span>
              {approval.decision === "approved" ? t("approval") : t("objection")} · {t("signedOnDevice")} · {sigSummary(approval.signature)}
              {approval.eip712 && <> · EIP-712 <code>{shortHex(approval.eip712, 3)}</code></>}
            </span>
          )}
          {ev.result && state !== "executed" && <span>{ev.result}</span>}
        </div>
      )}
      <footer>
        {t("intent")} <code>{shortHex(intentHash(bann), 5)}</code> · bann <code>{shortHex(bann.id, 4)}</code>
      </footer>
    </article>
  );
}

function BlockedCard({ ev }: { ev: Ev<"blocked"> }) {
  const t = useT();
  const sources = [...new Set(ev.findings.flatMap((f) => f.sources.map((s) => s.origin)))];
  return (
    <article className="blocked">
      <header>{t("blockedHead")}</header>
      <h3>{ev.title}</h3>
      <ul>
        {ev.reasons.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
      {sources.length > 0 && <p className="blocked-src">{t("source")}: {sources.join(", ")}</p>}
    </article>
  );
}

function Injection({ ev }: { ev: Ev<"injection"> }) {
  const t = useT();
  const lang = useContext(LangContext);
  return (
    <div className="inject">
      <strong>{t("quarantined")}</strong> {t("quarantinedIn")} {ev.prov.origin}. {t("asData")}
      <div className="chips">
        {ev.signals.map((s) => (
          <span key={s.rule} className="chip">
            {ruleLabel(lang, s.rule)}
          </span>
        ))}
      </div>
    </div>
  );
}

function A2ARow({ ev }: { ev: Ev<"a2a"> }) {
  return (
    <div className={`a2a ${ev.direction}`}>
      <span className="a2a-dir" aria-hidden>
        {ev.direction === "out" ? "→" : "←"}
      </span>
      <span>{ev.summary}</span>
    </div>
  );
}

function VaultRow({ ev }: { ev: Ev<"vault"> }) {
  const t = useT();
  const v = vaultLabel(useContext(LangContext), ev.event);
  if (ev.event.name === "MerchantSet") return null;
  return (
    <div className="chain">
      <span className="chain-tag">{t("onchain")}</span>
      <span className="chain-title">{v.title}</span>
      {v.amount && (
        <b className={`num ${v.sign === "+" ? "plus" : "minus"}`}>
          {v.sign}
          {v.amount}
        </b>
      )}
      <code>{shortHex(ev.tx, 3)}</code>
    </div>
  );
}

export function Chat({
  events,
  busy,
  onSend,
  onDecide,
  isPending,
  modeLabel,
  onToggleLang,
}: {
  events: AgentEvent[];
  busy: boolean;
  onSend: (t: string) => void;
  onDecide: (b: Bann, d: BannDecision) => void;
  isPending: (id: string) => boolean;
  modeLabel: string;
  onToggleLang: () => void;
}) {
  const t = useT();
  const lang = useContext(LangContext);
  const [text, setText] = useState("");
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [events]);
  const lastStatus = [...events].reverse().find((e) => e.type === "status") as Ev<"status"> | undefined;
  const submit = (t: string) => {
    if (busy || !t.trim()) return;
    onSend(t);
    setText("");
  };
  const fresh = !events.some((e) => e.type === "user");

  return (
    <section className="phone" aria-label="Banns app">
      <div className="statusbar">
        <span>9:41</span>
        <span className="notch" />
        <span>5G · 82%</span>
      </div>
      <div className="apphead">
        <div className="avatar" aria-hidden>
          <svg viewBox="0 0 24 24" width="20" height="20">
            <path d="M5 4h8a4 4 0 0 1 0 8H5zM5 12h9a4 4 0 0 1 0 8H5z" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" />
          </svg>
        </div>
        <div>
          <strong>Banns</strong>
          <small>{modeLabel}</small>
        </div>
      </div>
      <div className="feed" ref={scroller}>
        {events.map((e) => {
          switch (e.type) {
            case "user":
              return <div key={e.id} className="msg me">{e.text}</div>;
            case "assistant":
              return <div key={e.id} className="msg bot">{e.text}</div>;
            case "tool":
              return <ToolRow key={e.id} ev={e} />;
            case "bann":
              return <BannCard key={e.id} ev={e} onDecide={onDecide} canDecide={isPending(e.bann.id)} />;
            case "blocked":
              return <BlockedCard key={e.id} ev={e} />;
            case "injection":
              return <Injection key={e.id} ev={e} />;
            case "a2a":
              return <A2ARow key={e.id} ev={e} />;
            case "vault":
              return <VaultRow key={e.id} ev={e} />;
            default:
              return null;
          }
        })}
        {busy && lastStatus && <div className="typing">{lastStatus.text}</div>}
        {busy && !lastStatus && <div className="typing">{t("working")}</div>}
        {fresh && (
          <div className="starters">
            {SCENARIOS[lang].map((s) => (
              <button key={s.text} className="starter" onClick={() => submit(s.text)}>
                {s.text}
              </button>
            ))}
          </div>
        )}
      </div>
      {!fresh && (
        <div className="chipsbar">
          {SCENARIOS[lang].map((s) => (
            <button key={s.text} className="chip-btn" disabled={busy} onClick={() => submit(s.text)}>
              {s.label}
            </button>
          ))}
        </div>
      )}
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          submit(text);
        }}
      >
        <button type="button" className="lang" onClick={onToggleLang} aria-label={lang === "en" ? "한국어로 보기" : "Switch to English"}>
          {lang === "en" ? "한" : "EN"}
        </button>
        <input id="composer" value={text} onChange={(e) => setText(e.target.value)} placeholder={busy ? t("working") : t("ask")} autoComplete="off" />
        <button className="send" disabled={busy || !text.trim()} aria-label="Send">
          <svg viewBox="0 0 24 24" width="18" height="18">
            <path d="M4 12h14M13 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </form>
    </section>
  );
}
