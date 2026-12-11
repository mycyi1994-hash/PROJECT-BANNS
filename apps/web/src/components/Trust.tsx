import { useContext, useEffect, useState } from "react";
import {
  type AgentEvent,
  type AttackResult,
  type MemoryItem,
  type MemoryRecord,
  type Session,
  DEFAULT_DISCLOSURE,
  DEFAULT_VERIFY_POLICY,
  runRedTeam,
} from "@banns/core";
import { ruleLabel, shortHex, timeOf, toolLabel, usdt, vaultLabel } from "../format";
import { LangContext, type StrKey, useT } from "../i18n";

type Tab = "vault" | "banns" | "redteam" | "audit" | "privacy" | "keys";
const TABS: [Tab, StrKey][] = [
  ["vault", "tVault"],
  ["banns", "tBanns"],
  ["redteam", "tRed"],
  ["audit", "tAudit"],
  ["privacy", "tPrivacy"],
  ["keys", "tKeys"],
];

function Vault({ s, bump }: { s: Session; bump: () => void }) {
  const t = useT();
  const lang = useContext(LangContext);
  const v = s.vault;
  const now = Math.floor(Date.now() / 1000);
  const left = v.remainingToday(now);
  const spent = v.dailyLimit - left;
  const pct = Number((spent * 1000n) / (v.dailyLimit || 1n)) / 10;
  const owner = s.device.identity.evmAddress;
  const events = [...v.events].reverse().filter((e) => e.name !== "MerchantSet");
  return (
    <div className="pane">
      <div className="balance">
        <div>
          <small>{t("balance")}</small>
          <strong className="num">{usdt(v.balance)}</strong>
          <span className="muted">
            {t("vaultOn")} · <code>{shortHex(v.address)}</code>
          </span>
        </div>
        <button
          className={`btn ${v.paused ? "primary" : "danger"}`}
          onClick={() => {
            v.setPaused(owner, !v.paused, now);
            bump();
          }}
        >
          {v.paused ? t("resume") : t("freeze")}
        </button>
      </div>

      <div className="lanes">
        <section className="lane">
          <h4>{t("laneAuto")}</h4>
          <p className="muted">{t("laneAutoSub")}</p>
          <div className="meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
            <span style={{ width: `${Math.min(100, pct)}%` }} />
          </div>
          <div className="meter-legend">
            <span className="num">{t("spentToday")} {usdt(spent)}</span>
            <span className="num">{usdt(left)} {t("leftOf")} {usdt(v.dailyLimit)}</span>
          </div>
          <dl className="kv">
            <div>
              <dt>{t("perPayment")}</dt>
              <dd className="num">≤ {usdt(v.perTxLimit)}</dd>
            </div>
            <div>
              <dt>{t("allowlisted")}</dt>
              <dd>{s.world.merchants.filter((m) => v.isMerchant(m.address)).map((m) => m.name).join(", ")}</dd>
            </div>
          </dl>
        </section>
        <section className="lane">
          <h4>{t("laneMandate")}</h4>
          <p className="muted">{t("laneMandateSub")}</p>
          <dl className="kv">
            <div>
              <dt>{t("executedBanns")}</dt>
              <dd className="num">{v.used.size}</dd>
            </div>
            <div>
              <dt>{t("signature")}</dt>
              <dd>{t("sigWhat")}</dd>
            </div>
            <div>
              <dt>{t("status")}</dt>
              <dd>{v.paused ? t("frozen") : t("active")}</dd>
            </div>
          </dl>
        </section>
      </div>

      <h4>{t("chainEvents")}</h4>
      <ul className="ledger">
        {events.map((e, i) => {
          const l = vaultLabel(lang, e);
          return (
            <li key={i}>
              <span>{l.title}</span>
              {l.amount && (
                <b className={`num ${l.sign === "+" ? "plus" : "minus"}`}>
                  {l.sign}
                  {l.amount}
                </b>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Banns({ events }: { events: AgentEvent[] }) {
  const t = useT();
  const lang = useContext(LangContext);
  const banns = events.filter((e): e is Extract<AgentEvent, { type: "bann" }> => e.type === "bann");
  const blocked = events.filter((e): e is Extract<AgentEvent, { type: "blocked" }> => e.type === "blocked");
  const tools = events.filter((e): e is Extract<AgentEvent, { type: "tool" }> => e.type === "tool" && e.kind !== "read");
  const auto = tools.filter((t) => t.decision?.kind === "allow" && t.state === "done");
  return (
    <div className="pane">
      <div className="tally">
        <div>
          <strong className="num">{auto.length}</strong>
          <span>{t("ranAuto")}</span>
        </div>
        <div>
          <strong className="num">{banns.length}</strong>
          <span>{t("posted")}</span>
        </div>
        <div>
          <strong className="num">{blocked.length}</strong>
          <span>{t("blockedOut")}</span>
        </div>
      </div>
      {banns.length + blocked.length + auto.length === 0 && <p className="muted">{t("nothingYet")}</p>}
      <div className="scroll">
        <table className="stack">
          <thead>
            <tr>
              <th>{t("action")}</th>
              <th>{t("decision")}</th>
              <th>{t("why")}</th>
            </tr>
          </thead>
          <tbody>
            {tools.map((x) => {
              const b = x.bannId ? banns.find((y) => y.bann.id === x.bannId) : undefined;
              const [decision, tone] =
                x.state === "blocked" && x.decision?.kind === "deny" ? [t("dBlocked"), "red"] :
                x.decision?.kind === "allow" ? [x.decision.lane === "autonomous" ? t("laneAuto") : t("dAllowed"), "green"] :
                b ? [t("bannState", { s: t(`bs_${b.state}` as StrKey) }), b.state === "executed" ? "green" : b.state === "pending" || b.state === "approved" ? "amber" : "red"] :
                [x.state, "amber"];
              return (
                <tr key={x.id}>
                  <td data-l={t("action")}>{toolLabel(lang, x.tool)}{x.summary ? ` · ${x.summary}` : ""}</td>
                  <td data-l={t("decision")}><span className={`pill pill-${tone}`}>{decision}</span></td>
                  <td data-l={t("why")}>{x.decision?.reasons[0] ?? "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function RedTeam({ s }: { s: Session }) {
  const t = useT();
  const lang = useContext(LangContext);
  const [results, setResults] = useState<AttackResult[] | null>(null);
  const [running, setRunning] = useState(false);
  const blocked = results?.filter((r) => r.blocked).length ?? 0;
  return (
    <div className="pane">
      <div className="balance">
        <div>
          <small>{t("attacks")}</small>
          <strong className="num">{results ? t("blockedN", { a: blocked, b: results.length }) : t("attacksCount")}</strong>
          <span className="muted">{t("attacksSub")}</span>
        </div>
        <button
          className="btn primary"
          disabled={running}
          onClick={async () => {
            setRunning(true);
            setResults(await runRedTeam(s, lang));
            setRunning(false);
          }}
        >
          {running ? t("attacking") : results ? t("runAgain") : t("runRed")}
        </button>
      </div>
      {results && (
        <ol className="attacks">
          {results.map((r) => (
            <li key={r.id} className={r.blocked ? "ok" : "bad"}>
              <div className="attack-head">
                <strong>{r.attack}</strong>
                <span className={`pill pill-${r.blocked ? "green" : "red"}`}>{r.blocked ? t("blockedOf") : t("notBlocked")}</span>
              </div>
              <p>{r.defense}</p>
              <code className="wrap">{r.detail}</code>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function Audit({ s, bump }: { s: Session; bump: () => void }) {
  const t = useT();
  const log = s.agent.audit;
  const [anchor, setAnchor] = useState<{ root: string; seq: number; tx: string } | null>(null);
  const [tamper, setTamper] = useState<number | null>(null);
  const intact = log.verify() === -1;
  const entries = log.entries.slice(-40).reverse();
  return (
    <div className="pane">
      <div className="balance">
        <div>
          <small>{t("auditHead")}</small>
          <strong className="num">{log.entries.length} {t("entries")} · {intact ? t("intact") : t("broken")}</strong>
          <span className="muted">
            {t("head")} <code>{shortHex(log.head(), 6)}</code>
            {anchor && <> · {t("anchoredRoot")} <code>{shortHex(anchor.root, 5)}</code> {t("inTx")} <code>{shortHex(anchor.tx, 3)}</code></>}
          </span>
        </div>
        <div className="btn-row">
          <button
            className="btn ghost"
            disabled={log.entries.length < 3}
            onClick={() => {
              const copy = log.entries.map((e) => ({ ...e }));
              const i = Math.floor(copy.length / 2);
              copy[i] = { ...copy[i], data: { ...copy[i].data, edited: true } };
              setTamper(log.verify(copy));
            }}
          >
            {t("editHistory")}
          </button>
          <button
            className="btn primary"
            onClick={() => {
              setAnchor(s.agent.anchorAudit());
              bump();
            }}
          >
            {t("anchor")}
          </button>
        </div>
      </div>
      {tamper !== null && (
        <p className="note">
          {t("tamperNote", { n: tamper })}
        </p>
      )}
      <ol className="audit">
        {entries.map((e) => (
          <li key={e.seq}>
            <span className="seq num">#{e.seq}</span>
            <span className="type">{e.type}</span>
            <span className="muted ellip">{summarize(e.data)}</span>
            <code>{shortHex(e.hash, 4)}</code>
          </li>
        ))}
      </ol>
    </div>
  );
}

function summarize(d: Record<string, unknown>): string {
  const v = d.text ?? d.summary ?? d.title ?? d.event ?? d.tool ?? d.origin ?? "";
  return String(v).slice(0, 90);
}

function Privacy({ s, tick, events }: { s: Session; tick: number; events: AgentEvent[] }) {
  const t = useT();
  const lang = useContext(LangContext);
  const [items, setItems] = useState<MemoryItem[]>([]);
  const [cipher, setCipher] = useState<MemoryRecord[]>([]);
  useEffect(() => {
    void s.memory.list().then(setItems);
    setCipher(s.memory.ciphertexts());
  }, [s, tick]);
  const shared = events.filter((e): e is Extract<AgentEvent, { type: "a2a" }> => e.type === "a2a" && e.direction === "in");
  const injections = events.filter((e): e is Extract<AgentEvent, { type: "injection" }> => e.type === "injection");
  return (
    <div className="pane">
      <h4>{t("memory")}</h4>
      <p className="muted">{t("memorySub")}</p>
      {items.length === 0 ? (
        <p className="muted">{t("memoryEmpty")}</p>
      ) : (
        <ul className="mem">
          {items.map((m, i) => (
            <li key={m.id}>
              <span>{m.text}</span>
              <code className="wrap">{cipher[i]?.ciphertext.slice(0, 64)}…</code>
            </li>
          ))}
        </ul>
      )}

      <h4>{t("friendsShared")}</h4>
      <p className="muted">
        {t("disclosure", { a: DEFAULT_DISCLOSURE.shareWithFriends.join(", ").replace(/_/g, " "), b: DEFAULT_DISCLOSURE.neverShare.join(", ").replace(/_/g, " ") })}
      </p>
      {shared.length === 0 ? (
        <p className="muted">{t("noA2A")}</p>
      ) : (
        <ul className="mem">
          {shared.map((e) => (
            <li key={e.id}>
              <span>{e.summary}</span>
              <code>{t("signedWith")} {e.envelope.sig.parts.map((p) => p.alg).join(" + ")}</code>
            </li>
          ))}
        </ul>
      )}
      {[...s.friends.values()].map((f) => (
        <details key={f.name} className="private">
          <summary>{t("privateCal", { n: f.name })}</summary>
          <ul>
            {f.privateCalendar().map((c) => (
              <li key={c.title}>
                {c.day} {c.start}–{c.end} · {c.title} <em>{t("neverLeft", { n: f.name })}</em>
              </li>
            ))}
          </ul>
        </details>
      ))}

      <h4>{t("quarantine")}</h4>
      {injections.length === 0 ? (
        <p className="muted">{t("nothingFlagged")}</p>
      ) : (
        <ul className="mem">
          {injections.map((e) => (
            <li key={e.id}>
              <span>{e.prov.origin}</span>
              <code>{e.signals.map((x) => ruleLabel(lang, x.rule)).join(" · ")}</code>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Keys({ s }: { s: Session }) {
  const t = useT();
  const rows = [
    { who: t("yourDevice"), id: s.device.identity, note: t("yourDeviceNote") },
    { who: t("yourAgent"), id: s.agent.deps.agentKeys.identity, note: t("yourAgentNote") },
    ...[...s.friends.values()].map((f) => ({ who: t("friendAgent", { n: f.name }), id: f.identity, note: t("friendNote") })),
  ];
  return (
    <div className="pane">
      <p className="muted">
        {t("keysIntro")}
      </p>
      <p className="policy">
        {t("verifierPolicy")} <b>{DEFAULT_VERIFY_POLICY.require.join(" + ")}</b>
      </p>
      <div className="scroll">
        <table className="stack">
          <thead>
            <tr>
              <th>{t("identity")}</th>
              <th>{t("keys")}</th>
              <th>EVM</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id.id}>
                <td data-l={t("identity")}>
                  <b>{r.who}</b>
                  <br />
                  <code>{r.id.id.slice(0, 22)}…</code>
                  <br />
                  <span className="muted">{r.note}</span>
                </td>
                <td data-l={t("keys")}>
                  {r.id.keys.map((k) => (
                    <div key={k.alg}>
                      {k.alg} <span className="muted num">{(k.publicKey.length - 2) / 2} B</span>
                    </div>
                  ))}
                </td>
                <td data-l="EVM">
                  <code>{shortHex(r.id.evmAddress)}</code>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function Trust({ s, events, tick, bump }: { s: Session; events: AgentEvent[]; tick: number; bump: () => void }) {
  const t = useT();
  const [tab, setTab] = useState<Tab>("vault");
  return (
    <section className="trust" aria-label={t("trust")}>
      <div className="trust-head">
        <h2>{t("trust")}</h2>
        <span className="muted">{t("updated")} {timeOf(Date.now())}</span>
      </div>
      <nav className="tabs" role="tablist">
        {TABS.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? "on" : ""} onClick={() => setTab(id)}>
            {t(label)}
          </button>
        ))}
      </nav>
      {tab === "vault" && <Vault s={s} bump={bump} />}
      {tab === "banns" && <Banns events={events} />}
      {tab === "redteam" && <RedTeam s={s} />}
      {tab === "audit" && <Audit s={s} bump={bump} />}
      {tab === "privacy" && <Privacy s={s} tick={tick} events={events} />}
      {tab === "keys" && <Keys s={s} />}
    </section>
  );
}
