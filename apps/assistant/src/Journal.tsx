import { useState } from "react";
import { useApp } from "./app-context";
import { IconChevronRight, IconShield } from "./icons";
import { locale, num, t, tx } from "./i18n";
import { MOODS, editTrade, tradePnl, useJournal, weekStats, type Mood, type Trade } from "./journal";
import { Bars } from "./Report";
import { useStore } from "./store";
import { Chips, Empty, Sheet, SheetHead, TokenIcon } from "./ui";

type Filter = "all" | "win" | "loss" | "off";

const signed = (n: number) => `${n >= 0 ? "+" : "-"}$${num(Math.abs(n), 2)}`;

function dayLabel(ts: number) {
  return new Date(ts).toLocaleDateString(locale(), { month: "long", day: "numeric", weekday: "short" });
}

const tradeName = (x: Trade) => `${x.symbol} ${x.side === "long" ? t("롱", "long") : t("숏", "short")} ${x.leverage}x`;

export function Journal() {
  const all = useJournal();
  const { go } = useApp();
  const [filter, setFilter] = useState<Filter>("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const w = weekStats(all);
  const open = all.find((x) => x.id === openId);

  const list = all.filter((x) => (filter === "win" ? tradePnl(x) >= 0 : filter === "loss" ? tradePnl(x) < 0 : filter === "off" ? x.mood !== "plan" : true));
  const groups: [string, Trade[]][] = [];
  list.forEach((x) => {
    const label = dayLabel(x.closedAt);
    const last = groups[groups.length - 1];
    if (last && last[0] === label) last[1].push(x);
    else groups.push([label, [x]]);
  });

  return (
    <div className="page">
      <section className="hero">
        <b className={`hero-num ${w.net >= 0 ? "up" : "down"}`}>{signed(w.net)}</b>
        <Bars w={w} labels={false} />
      </section>

      <button className="report-entry" onClick={() => go("report")}>
        <b>{t("주간 리포트", "Weekly report")}</b>
        <IconChevronRight size={18} />
      </button>


      <section className="section">
        <Chips
          label={t("필터", "Filter")}
          value={filter}
          onChange={setFilter}
          options={[
            ["all", t("전체", "All")],
            ["win", t("이익", "Wins")],
            ["loss", t("손실", "Losses")],
            ["off", t("계획 밖", "Off-plan")],
          ]}
        />
        {groups.length === 0 && <Empty title={t("매매 없음", "No trades")} />}
        {groups.map(([label, items]) => (
          <div key={label} className="journal-day">
            <h3>{label}</h3>
            <ul className="rows">
              {items.map((x) => {
                const p = tradePnl(x);
                return (
                  <li key={x.id}>
                    <button className="row" onClick={() => setOpenId(x.id)}>
                      <TokenIcon token={x.symbol} size={36} />
                      <span className="row-text">
                        <b>{tradeName(x)}</b>
                        {x.mood !== "plan" && <i className={`why is-${MOODS[x.mood].tone}`}>{tx(MOODS[x.mood].label)}</i>}
                      </span>
                      <span className="row-end">
                        <b className={p >= 0 ? "up" : "down"}>{signed(p)}</b>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </section>

      {open && <TradeSheet trade={open} onClose={() => setOpenId(null)} />}
    </div>
  );
}

function TradeSheet({ trade: x, onClose }: { trade: Trade; onClose: () => void }) {
  const s = useStore();
  const { ask } = useApp();
  const p = tradePnl(x);
  const fix: { has: boolean; prompt: string; label: string } | null =
    x.mood === "revenge"
      ? { has: !!s.hasRule("cooldown"), prompt: t("손실 나면 30분 동안 주문 막아줘", "Block orders for 30 minutes after a loss"), label: t("손실 뒤 30분 멈춤 걸기", "Set a 30-minute pause") }
      : x.mood === "impulse"
        ? { has: !!s.hasRule("night"), prompt: t("새벽 1시 이후에는 주문 막아줘", "Block orders after 1 AM"), label: t("새벽 주문 막기", "Block late-night orders") }
        : x.mood === "fomo"
          ? { has: !!s.hasRule("leverage"), prompt: t("레버리지 5배 넘으면 막아줘", "Block leverage above 5x"), label: t("레버리지 상한 걸기", "Cap leverage") }
          : null;
  return (
    <Sheet label={tradeName(x)} onClose={onClose} tall>
      <SheetHead title={tradeName(x)} lead={<TokenIcon token={x.symbol} size={34} />} onClose={onClose} />
      <div className="trade-pnl">
        <b className={p >= 0 ? "up" : "down"}>{signed(p)}</b>
      </div>
      <div className="mood-pick" role="radiogroup" aria-label={t("매매 이유", "Reason")}>
          {(Object.keys(MOODS) as Mood[]).map((m) => (
            <button key={m} role="radio" aria-checked={x.mood === m} className={`chip${x.mood === m ? " is-on" : ""}`} onClick={() => editTrade(x.id, { mood: m })}>
              {tx(MOODS[m].label)}
            </button>
          ))}
      </div>
      {fix &&
        (fix.has ? (
          <p className="approval-done">
            <IconShield size={16} /> {t("규칙 적용 중", "Rule in force")}
          </p>
        ) : (
          <button
            className="btn is-yellow wide"
            onClick={() => {
              onClose();
              ask(fix.prompt);
            }}
          >
            <IconShield size={17} /> {fix.label}
          </button>
        ))}
    </Sheet>
  );
}
