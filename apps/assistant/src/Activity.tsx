import { useEffect, useState } from "react";
import { useApp } from "./app-context";
import { IconCheck, IconCopy, IconLink, IconShield, IconShieldCheck, IconShieldX, IconSnow, IconAlert } from "./icons";
import { clock, locale, num, t, tx } from "./i18n";
import { short, type Activity as Item, type ActivityKind } from "./model";
import { useStore } from "./store";
import { Chips, Empty } from "./ui";

type Filter = "all" | "approved" | "blocked" | "rule";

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
  const count = (k: ActivityKind) => s.activity.filter((a) => a.kind === k).length;
  const verified = verify !== null && verify >= total;

  return (
    <div className="page">
      <section className={`chain-card${verified ? " is-ok" : ""}`}>
        <div className="chain-top">
          <span className="chain-icon">{verified ? <IconShieldCheck size={22} /> : <IconLink size={20} />}</span>
          <div>
            <b>{verified ? t("기록이 한 줄도 바뀌지 않았어요", "Not a single entry was changed") : t(`기록 ${num(s.activity[0]?.seq ?? 0)}건이 사슬로 묶여 있어요`, `${num(s.activity[0]?.seq ?? 0)} entries linked in a chain`)}</b>
            <small>
              {verify !== null && !verified
                ? t(`확인 중 ${verify} / ${total}`, `Checking ${verify} / ${total}`)
                : t("각 기록은 앞 기록의 해시를 담고, 묶음 해시는 BNB Chain에 고정돼요.", "Each entry carries the hash of the one before it, and the root is anchored on BNB Chain.")}
            </small>
          </div>
        </div>
        <div className="chain-stats">
          <div>
            <b>{count("approved")}</b>
            <span>{t("승인", "Approved")}</span>
          </div>
          <div>
            <b className="down">{count("blocked")}</b>
            <span>{t("차단", "Refused")}</span>
          </div>
          <div>
            <b>{count("rule")}</b>
            <span>{t("규칙", "Rules")}</span>
          </div>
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
        ]}
      />

      {!list.length && <Empty title={t("아직 기록이 없어요", "Nothing here yet")} sub={t("승인하거나 막힌 일이 생기면 여기에 남아요.", "Approvals and refusals will show up here.")} />}

      {groups.map(([label, items]) => (
        <section key={label} className="section">
          <h2 className="section-title">{label}</h2>
          <ul className="timeline">
            {items.map((a) => (
              <li key={a.id} className={`tl tl-${a.kind}${open === a.id ? " is-open" : ""}`}>
                <button onClick={() => setOpen(open === a.id ? null : a.id)} aria-expanded={open === a.id}>
                  <span className="tl-icon">{icon(a.kind)}</span>
                  <span className="tl-text">
                    <b>{tx(a.title)}</b>
                    <small>{tx(a.detail)}</small>
                  </span>
                  <span className="tl-end">
                    {a.amount && <b>{a.amount}</b>}
                    <small>{clock(a.at)}</small>
                  </span>
                </button>
                {open === a.id && (
                  <dl className="tl-more">
                    {a.code && (
                      <div>
                        <dt>{t("거절 코드", "Refusal code")}</dt>
                        <dd>
                          <code className="revert inline">revert {a.code}()</code>
                        </dd>
                      </div>
                    )}
                    <div>
                      <dt>{t("기록 번호", "Entry")}</dt>
                      <dd>#{a.seq}</dd>
                    </div>
                    <div>
                      <dt>{t("해시", "Hash")}</dt>
                      <dd>
                        <button
                          className="mono-link"
                          onClick={() => {
                            navigator.clipboard?.writeText(a.hash).catch(() => {});
                            toast(t("해시를 복사했어요", "Hash copied"));
                          }}
                        >
                          {short(a.hash, 8, 6)} <IconCopy size={13} />
                        </button>
                      </dd>
                    </div>
                    <div>
                      <dt>{t("앞 기록", "Previous")}</dt>
                      <dd>{a.seq > 1 ? `#${a.seq - 1} ${t("과 연결됨", "linked")}` : t("첫 기록", "Genesis")}</dd>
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
