import { useApp } from "./app-context";
import { Change, PortfolioCard } from "./cards";
import { IconAlarm, IconChevronRight, IconLock, IconShield, IconTrend } from "./icons";
import { locale, t, tx, usd, type Bi } from "./i18n";
import { TOKENS, liqDistance, type TokenId } from "./model";
import { DAY_NAMES, useJournal, weekStats } from "./journal";
import { useStore } from "./store";
import { Spark, Stars, TokenIcon } from "./ui";

const events: { when: Bi; inHours: number; title: Bi; level: 1 | 2 | 3; ask: Bi }[] = [
  {
    when: ["오늘 22:30", "Today 10:30 PM"],
    inHours: 3,
    title: ["미국 물가 발표 (CPI)", "US inflation (CPI)"],
    level: 3,
    ask: ["오늘 밤 물가 발표 일정 알려줘", "Tell me about tonight's inflation release"],
  },
  {
    when: ["내일 03:00", "Tomorrow 3:00 AM"],
    inHours: 8,
    title: ["미국 30년물 국채 입찰", "US 30-year bond auction"],
    level: 1,
    ask: ["국채 입찰이 뭔지 쉽게 설명해줘", "Explain bond auctions simply"],
  },
  {
    when: ["12월 17일 04:00", "Dec 17, 4:00 AM"],
    inHours: 150,
    title: ["미국 금리 결정 (FOMC)", "US rate decision (FOMC)"],
    level: 3,
    ask: ["금리 인하가 뭔지 쉽게 설명해줘", "Explain rate cuts simply"],
  },
];


function inTime(h: number) {
  if (h < 24) return t(`${h}시간 후`, `in ${h}h`);
  const d = Math.round(h / 24);
  return t(`${d}일 후`, `in ${d}d`);
}

function Mood({ value }: { value: number }) {
  const label = value < 25 ? t("극심한 공포", "Extreme fear") : value < 45 ? t("공포", "Fear") : value < 55 ? t("중립", "Neutral") : value < 75 ? t("탐욕", "Greed") : t("극심한 탐욕", "Extreme greed");
  const angle = -90 + (value / 100) * 180;
  return (
    <div className="mood">
      <svg viewBox="0 0 120 68" aria-hidden="true">
        <path d="M10 60a50 50 0 0 1 100 0" fill="none" stroke="var(--soft-2)" strokeWidth="10" strokeLinecap="round" />
        <path d="M10 60a50 50 0 0 1 100 0" fill="none" stroke="url(#mood)" strokeWidth="10" strokeLinecap="round" strokeDasharray={`${(value / 100) * 157} 157`} />
        <defs>
          <linearGradient id="mood" x1="0" x2="1">
            <stop offset="0" stopColor="#e5484d" />
            <stop offset="0.5" stopColor="#f0b90b" />
            <stop offset="1" stopColor="#12a150" />
          </linearGradient>
        </defs>
        <g transform={`rotate(${angle} 60 60)`}>
          <path d="M60 60V22" stroke="var(--ink)" strokeWidth="3" strokeLinecap="round" />
        </g>
        <circle cx="60" cy="60" r="5" fill="var(--ink)" />
      </svg>
      <div>
        <b>{value}</b>
        <span>{label}</span>
      </div>
    </div>
  );
}

export function Today() {
  const s = useStore();
  const { ask, go } = useApp();
  const pos = s.positions[0];
  const date = new Date().toLocaleDateString(locale(), { month: "long", day: "numeric", weekday: "long" });
  const watch: TokenId[] = ["BTC", "ETH", "BNB", "SOL"];
  const stats = weekStats(useJournal());
  const week = stats.days.map((d, i) => ({ ...d, d: DAY_NAMES[i] }));
  const maxDay = Math.max(...week.map((w) => w.win + w.loss), 1);

  const todo: { icon: React.ReactNode; title: string; onClick: () => void; hot?: boolean }[] = [
    {
      icon: <IconAlarm size={18} />,
      title: t("22:30 미국 물가 발표", "US inflation at 10:30 PM"),
      onClick: () => ask(t("오늘 밤 물가 발표 일정 알려줘", "Tell me about tonight's inflation release")),
      hot: true,
    },
  ];
  if (pos) {
    const d = liqDistance(pos, s.price(pos.symbol));
    todo.push({
      icon: <IconTrend size={18} />,
      title: t(`${pos.symbol} 롱 청산가까지 ${d.toFixed(1)}%`, `${pos.symbol} long is ${d.toFixed(1)}% from liquidation`),
      onClick: () => ask(t(`${pos.symbol} 롱 청산 위험 알려줘`, `How close is my ${pos.symbol} long to liquidation?`)),
    });
  }
  if (s.allowances) todo.push({
    icon: <IconLock size={18} />,
    title: t("무제한 토큰 권한 1건", "1 unlimited token permission"),
    onClick: () => ask(t("열려 있는 무제한 토큰 권한 회수해줘", "Revoke the open unlimited token permission")),
  });
  if (!s.hasRule("cooldown")) {
    todo.push({
      icon: <IconShield size={18} />,
      title: t(`손실 직후 재진입 ${stats.revenge}번`, `${stats.revenge} revenge entries`),
      onClick: () => ask(t("손실 나면 30분 동안 주문 막아줘", "Block orders for 30 minutes after a loss")),
    });
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1>{date}</h1>
      </div>

      <PortfolioCard compact />

      <section className="section">
        <h2 className="section-title">{t("오늘 챙길 것", "Needs your attention")}</h2>
        <ul className="todo">
          {todo.map((x) => (
            <li key={x.title}>
              <button className={x.hot ? "is-hot" : ""} onClick={x.onClick}>
                <span className="todo-icon">{x.icon}</span>
                <span className="todo-text">
                  <b>{x.title}</b>
                </span>
                <IconChevronRight size={17} />
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="section">
        <h2 className="section-title">{t("다가오는 일정", "Coming up")}</h2>
        <ul className="events">
          {events.map((e) => (
            <li key={e.title[0]}>
              <button onClick={() => ask(tx(e.ask))}>
                <div className="event-when">
                  <b>{tx(e.when)}</b>
                  <span>{inTime(e.inHours)}</span>
                </div>
                <div className="event-body">
                  <div className="cal-title">
                    {tx(e.title)} <Stars level={e.level} />
                  </div>
                </div>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="section">
        <div className="section-row">
          <h2 className="section-title">{t("관심 종목", "Watchlist")}</h2>
          <span className="muted small">{t("24시간", "24h")}</span>
        </div>
        <ul className="rows">
          {watch.map((tk) => {
            const m = s.market[tk];
            return (
              <li key={tk}>
                <button className="row" onClick={() => ask(t(`${tk} 지금 어때?`, `How is ${tk} doing?`))}>
                  <TokenIcon token={tk} size={36} />
                  <span className="row-text">
                    <b>{tk}</b>
                    <small>{tx(TOKENS[tk].name)}</small>
                  </span>
                  <Spark points={m.points} up={m.change >= 0} />
                  <span className="row-end">
                    <b>{usd(m.price)}</b>
                    <Change value={m.change} />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="section two-up">
        <div className="card flat">
          <div className="card-head">
            <span>{t("시장 분위기", "Market mood")}</span>
          </div>
          <Mood value={62} />
        </div>
        <div className="card flat">
          <div className="card-head">
            <span>{t("펀딩비", "Funding")}</span>
          </div>
          <div className="kv-big">
            <b>{pos ? `-${(pos.size * s.price(pos.symbol) * pos.funding * 3).toFixed(2)}` : "0.00"}</b>
            <span>{t("USDC / 하루", "USDC / day")}</span>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="section-row">
          <h2 className="section-title">{t("지난주 매매", "Last week")}</h2>
          <button className="link" onClick={() => go("report")}>
            {t("주간 리포트", "Weekly report")}
          </button>
        </div>
        <div className="card flat">
          <div className="stats">
            <div>
              <b>{stats.trades.length}</b>
              <span>{t("거래", "Trades")}</span>
            </div>
            <div>
              <b>{stats.winRate}%</b>
              <span>{t("승률", "Win rate")}</span>
            </div>
            <div>
              <b className="down">{stats.revenge}</b>
              <span>{t("손실 직후 재진입", "Revenge entries")}</span>
            </div>
          </div>
          <div className="weekbars" aria-hidden="true">
            {week.map((w, i) => (
              <div key={i}>
                <div className="weekbar">
                  <i className="loss" style={{ height: `${(w.loss / maxDay) * 100}%` }} />
                  <i className="win" style={{ height: `${(w.win / maxDay) * 100}%` }} />
                </div>
                <span>{tx(w.d).slice(0, 1)}</span>
              </div>
            ))}
          </div>
          {!s.hasRule("cooldown") && (
            <button className="btn is-soft wide" onClick={() => ask(t("손실 나면 30분 동안 주문 막아줘", "Block orders for 30 minutes after a loss"))}>
              <IconShield size={17} /> {t("30분 멈춤 규칙 걸기", "Set a 30-minute pause")}
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
