import { useState } from "react";
import { useApp } from "./app-context";
import { IconChevronRight, IconShield } from "./icons";
import { clock, locale, num, pct, t, tx, usd } from "./i18n";
import { MOODS, editTrade, tradePnl, tradeRoi, useJournal, weekStats, type Mood, type Trade } from "./journal";
import { useStore } from "./store";
import { Chips, Empty, Sheet, SheetHead, TokenIcon } from "./ui";

type Filter = "all" | "win" | "loss" | "off";

const signed = (n: number) => `${n >= 0 ? "+" : "-"}$${num(Math.abs(n), 2)}`;

function dayLabel(ts: number) {
  return new Date(ts).toLocaleDateString(locale(), { month: "long", day: "numeric", weekday: "short" });
}

function held(x: Trade) {
  const m = Math.round((x.closedAt - x.openedAt) / 60_000);
  return m < 60 ? t(`${m}분 보유`, `held ${m} min`) : t(`${Math.floor(m / 60)}시간 ${m % 60}분 보유`, `held ${Math.floor(m / 60)} h ${m % 60} min`);
}

export const tradeName = (x: Trade) => `${x.symbol} ${x.side === "long" ? t("롱", "long") : t("숏", "short")} ${x.leverage}x`;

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
  const rate = (b: { n: number; wins: number }) => (b.n ? Math.round((b.wins / b.n) * 100) : 0);

  return (
    <div className="page">
      <section className="hero">
        <small>{t("지난주 실현 손익", "Realized last week")}</small>
        <b className={`hero-num ${w.net >= 0 ? "up" : "down"}`}>{signed(w.net)}</b>
        <span className="muted small">{t(`${w.trades.length}번 거래 · ${w.wins}번 이김 · 승률 ${w.winRate}%`, `${w.trades.length} trades · ${w.wins} won · ${w.winRate}% win rate`)}</span>
      </section>

      <button className="report-entry" onClick={() => go("report")}>
        <span>
          <b>{t("주간 리포트 보기", "Open the weekly report")}</b>
          <small>{t("한 주를 다섯 장으로 정리했어요", "Your week in five cards")}</small>
        </span>
        <IconChevronRight size={18} />
      </button>

      <section className="section">
        <h2 className="section-title">{t("계획한 매매와 아닌 매매", "Planned trades vs the rest")}</h2>
        <div className="card flat versus">
          <div>
            <span>{t("계획대로", "As planned")}</span>
            <b className="up">{rate(w.planned)}%</b>
            <small>{t(`${w.planned.n}번 중 ${w.planned.wins}번 이김`, `${w.planned.wins} of ${w.planned.n} won`)}</small>
            <em className="up">{signed(w.planned.net)}</em>
          </div>
          <div>
            <span>{t("계획에 없던 매매", "Off-plan")}</span>
            <b className="down">{rate(w.unplanned)}%</b>
            <small>{t(`${w.unplanned.n}번 중 ${w.unplanned.wins}번 이김`, `${w.unplanned.wins} of ${w.unplanned.n} won`)}</small>
            <em className="down">{signed(w.unplanned.net)}</em>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="section-row">
          <h2 className="section-title">{t("매매 기록", "Trades")}</h2>
        </div>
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
        {groups.length === 0 && <Empty title={t("해당하는 매매가 없어요", "No trades match")} />}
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
                        <small>
                          {clock(x.closedAt)} · <i className={`why is-${MOODS[x.mood].tone}`}>{tx(MOODS[x.mood].label)}</i>
                        </small>
                      </span>
                      <span className="row-end">
                        <b className={p >= 0 ? "up" : "down"}>{signed(p)}</b>
                        <small className="muted">{pct(tradeRoi(x))}</small>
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
      ? { has: !!s.hasRule("cooldown"), prompt: t("손실 나면 30분 동안 주문 막아줘", "Block orders for 30 minutes after a loss"), label: t("손실 뒤 30분 멈춤 규칙 걸기", "Set a 30-minute pause after losses") }
      : x.mood === "impulse"
        ? { has: !!s.hasRule("night"), prompt: t("새벽 1시 이후에는 주문 막아줘", "Block orders after 1 AM"), label: t("새벽 주문 막는 규칙 걸기", "Block late-night orders") }
        : x.mood === "fomo"
          ? { has: !!s.hasRule("leverage"), prompt: t("레버리지 5배 넘으면 막아줘", "Block leverage above 5x"), label: t("레버리지 상한 규칙 걸기", "Cap my leverage") }
          : null;
  return (
    <Sheet label={tradeName(x)} onClose={onClose} tall>
      <SheetHead title={tradeName(x)} lead={<TokenIcon token={x.symbol} size={34} />} onClose={onClose} />
      <div className="trade-pnl">
        <b className={p >= 0 ? "up" : "down"}>{signed(p)}</b>
        <span className={`delta ${p >= 0 ? "up" : "down"}`}>{pct(tradeRoi(x))}</span>
      </div>
      <dl className="kv">
        <div>
          <dt>{t("진입 → 정리", "Entry → exit")}</dt>
          <dd>
            {usd(x.entry)} → {usd(x.exit)}
          </dd>
        </div>
        <div>
          <dt>{t("크기", "Size")}</dt>
          <dd>
            {x.size} {x.symbol} · {usd(x.entry * x.size, 0)}
          </dd>
        </div>
        <div>
          <dt>{t("시간", "When")}</dt>
          <dd>
            {dayLabel(x.closedAt)} {clock(x.closedAt)} · {held(x)}
          </dd>
        </div>
      </dl>
      <div className="lesson">
        <small>{t("Banns가 본 이 매매", "How Banns read this trade")}</small>
        <p>{tx(x.lesson)}</p>
      </div>
      <div>
        <small className="field-label">{t("왜 들어갔나요?", "Why did you take it?")}</small>
        <div className="mood-pick" role="radiogroup" aria-label={t("매매 이유", "Reason")}>
          {(Object.keys(MOODS) as Mood[]).map((m) => (
            <button key={m} role="radio" aria-checked={x.mood === m} className={`chip${x.mood === m ? " is-on" : ""}`} onClick={() => editTrade(x.id, { mood: m })}>
              {tx(MOODS[m].label)}
            </button>
          ))}
        </div>
      </div>
      <label className="note">
        <small className="field-label">{t("메모", "Note")}</small>
        <textarea
          rows={2}
          defaultValue={x.note ?? ""}
          placeholder={t("다음에 같은 상황이면 어떻게 할지 적어 두세요", "What would you do next time in the same spot?")}
          onBlur={(e) => editTrade(x.id, { note: e.target.value.trim() || undefined })}
        />
      </label>
      {fix &&
        (fix.has ? (
          <p className="approval-done">
            <IconShield size={16} /> {t("이 실수는 이미 규칙이 막고 있어요.", "A rule already guards against this.")}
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
