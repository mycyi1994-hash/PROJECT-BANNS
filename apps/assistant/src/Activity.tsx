import { useEffect, useState } from "react";
import { copyAnd } from "./clipboard";
import { useApp } from "./app-context";
import { chain, txUrl } from "./chain";
import type { ChainEntry } from "./onchain";
import { useMyVault } from "./wallet";
import { IconCheck, IconCopy, IconLink, IconOpen, IconShield, IconShieldCheck, IconShieldX, IconSnow, IconAlert } from "./icons";
import { clock, locale, num, t, tx } from "./i18n";
import { short, type Activity as Item, type ActivityKind } from "./model";
import { useStore } from "./store";
import { Chips, Empty } from "./ui";

type Filter = "all" | "approved" | "blocked" | "rule" | "chain";

const icon = (k: ActivityKind) =>
  k === "approved" ? <IconCheck size={16} /> : k === "blocked" ? <IconShieldX size={17} /> : k === "rule" ? <IconShield size={16} /> : k === "connect" ? <IconLink size={16} /> : k === "freeze" ? <IconSnow size={16} /> : <IconAlert size={16} />;

function dayLabel(ts: number) {
  const d = new Date(ts);
  const today = new Date();
  const y = new Date(Date.now() - 86_400_000);
  if (d.toDateString() === today.toDateString()) return t("오늘", "Today");
  if (d.toDateString() === y.toDateString()) return t("어제", "Yesterday");
  return d.toLocaleDateString(locale(), { month: "long", day: "numeric", weekday: "short" });
}

export function Activity() {
  const s = useStore();
  const { toast } = useApp();
  const [filter, setFilter] = useState<Filter>("all");
  const [open, setOpen] = useState<string | null>(null);
  const [verify, setVerify] = useState<number | null>(null);
  const total = s.activity.length;
  const mine = useMyVault();
  const [onChain, setOnChain] = useState<ChainEntry[] | "loading" | "failed">("loading");

  // With a vault of the visitor's own, its history is read from the chain itself.
  useEffect(() => {
    if (filter !== "chain" || !mine) return;
    let alive = true;
    setOnChain("loading");
    import("./onchain")
      .then((m) => m.vaultEvents())
      .then((x) => alive && setOnChain(x), () => alive && setOnChain("failed"));
    return () => {
      alive = false;
    };
  }, [filter, mine]);

  // Walk the hash chain entry by entry so the check is visible, not just claimed.
  useEffect(() => {
    if (verify === null || verify >= total) return;
    const id = window.setTimeout(() => setVerify((v) => Math.min(total, (v ?? 0) + Math.max(1, Math.ceil(total / 14)))), 70);
    return () => window.clearTimeout(id);
  }, [verify, total]);

  const list = s.activity.filter((a) => filter === "all" || a.kind === filter);
  const groups: [string, Item[]][] = [];
  list.forEach((a) => {
    const label = dayLabel(a.at);
    const g = groups[groups.length - 1];
    if (g && g[0] === label) g[1].push(a);
    else groups.push([label, [a]]);
  });
  const verified = verify !== null && verify >= total;

  return (
    <div className="page">
      <section className={`chain-card${verified ? " is-ok" : ""}`}>
        <div className="chain-top">
          <span className="chain-icon">{verified ? <IconShieldCheck size={22} /> : <IconLink size={20} />}</span>
          <b>{verified ? t("위조 없음", "No tampering") : verify !== null ? t(`확인 중 ${verify} / ${total}`, `Checking ${verify} / ${total}`) : t(`기록 ${num(s.activity[0]?.seq ?? 0)}건`, `${num(s.activity[0]?.seq ?? 0)} entries`)}</b>
          <button className="btn is-soft small" onClick={() => setVerify(0)} disabled={verify !== null && !verified}>
            {verified ? t("다시 확인", "Check again") : t("위조 확인", "Verify")}
          </button>
        </div>
      </section>

      <Chips
        label={t("종류", "Kind")}
        value={filter}
        onChange={setFilter}
        options={[
          ["all", t("전체", "All")],
          ["approved", t("승인", "Approved")],
          ["blocked", t("차단", "Refused")],
          ["rule", t("규칙", "Rules")],
          ...(mine ? ([["chain", t("체인", "Chain")]] as [Filter, string][]) : []),
        ]}
      />

      {filter === "chain" && <ChainList entries={onChain} />}

      {filter !== "chain" && !list.length && <Empty title={t("기록 없음", "No entries")} />}

      {filter !== "chain" && groups.map(([label, items]) => (
        <section key={label} className="section">
          <h2 className="section-title">{label}</h2>
          <ul className="timeline">
            {items.map((a) => (
              <li key={a.id} className={`tl tl-${a.kind}${open === a.id ? " is-open" : ""}`}>
                <button onClick={() => setOpen(open === a.id ? null : a.id)} aria-expanded={open === a.id}>
                  <span className="tl-icon">{icon(a.kind)}</span>
                  <span className="tl-text">
                    <b>{tx(a.title)}</b>
                  </span>
                  <span className="tl-end">{clock(a.at)}</span>
                </button>
                {open === a.id && (
                  <dl className="tl-more">
                    {a.amount && !a.code && (
                      <div>
                        <dt>{t("금액", "Amount")}</dt>
                        <dd>{a.amount}</dd>
                      </div>
                    )}
                    {a.code && (
                      <div>
                        <dt>{t("거절 코드", "Refusal code")}</dt>
                        <dd>
                          <code className="revert inline">revert {a.code}()</code>
                        </dd>
                      </div>
                    )}
                    <div>
                      <dt>{t("해시", "Hash")}</dt>
                      <dd>
                        <button
                          className="mono-link"
                          onClick={() => {
                            copyAnd(a.hash, toast);
                          }}
                        >
                          {short(a.hash, 8, 6)} <IconCopy size={13} />
                        </button>
                        {txUrl(a.hash) && (
                          <a className="mono-link" href={txUrl(a.hash)} target="_blank" rel="noreferrer" aria-label={t("블록 탐색기에서 보기", "Open in the block explorer")}>
                            <IconOpen size={14} />
                          </a>
                        )}
                      </dd>
                    </div>
                  </dl>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** The visitor's vault's events, newest first; each opens its transaction in the explorer. */
function ChainList({ entries }: { entries: ChainEntry[] | "loading" | "failed" }) {
  if (entries === "loading")
    return (
      <div className="chain-wait">
        <i className="spin" />
      </div>
    );
  if (entries === "failed") return <Empty title={t("체인을 못 읽었어요", "Could not read the chain")} />;
  if (!entries.length) return <Empty title={t("기록 없음", "No entries")} />;
  return (
    <section className="section">
      <ul className="timeline">
        {entries.map((e, i) => (
          <li key={`${e.hash}-${i}`} className={`tl tl-${e.kind}`}>
            <a href={chain ? `${chain.explorer}/tx/${e.hash}` : undefined} target="_blank" rel="noreferrer">
              <span className="tl-icon">{icon(e.kind)}</span>
              <span className="tl-text">
                <b>{tx(e.title)}</b>
                {e.code ? <code className="revert inline">{e.code}</code> : e.amount ? <small>{e.amount}</small> : null}
              </span>
              <span className="tl-end">{clock(e.at)}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
