import { useApp } from "./app-context";
import { Change, PortfolioCard } from "./cards";
import { IconAlarm, IconChevronRight, IconLock, IconShield, IconTrend } from "./icons";
import { locale, t, tx, usd, type Bi } from "./i18n";
import { TOKENS, liqDistance, type TokenId } from "./model";
import { useStore } from "./store";
import { Spark, Stars, TokenIcon } from "./ui";

const events: { when: Bi; inHours: number; title: Bi; level: 1 | 2 | 3; plain: Bi; ask: Bi }[] = [
  {
    when: ["오늘 22:30", "Today 10:30 PM"],
    inHours: 3,
    title: ["미국 물가 발표 (CPI)", "US inflation (CPI)"],
    level: 3,
    plain: ["물가가 높게 나오면 금리 인하가 늦어질 수 있어요.", "A hot number can push rate cuts further out."],
    ask: ["오늘 밤 물가 발표 일정 알려줘", "Tell me about tonight's inflation release"],
  },
  {
    when: ["내일 03:00", "Tomorrow 3:00 AM"],
    inHours: 8,
    title: ["미국 30년물 국채 입찰", "US 30-year bond auction"],
    level: 1,
    plain: ["장기 금리 방향을 보는 이벤트예요.", "A read on where long-term rates are heading."],
    ask: ["국채 입찰이 뭔지 쉽게 설명해줘", "Explain bond auctions simply"],
  },
  {
    when: ["12월 17일 04:00", "Dec 17, 4:00 AM"],
    inHours: 150,
    title: ["미국 금리 결정 (FOMC)", "US rate decision (FOMC)"],
    level: 3,
    plain: ["이번 달 가장 큰 일정이에요.", "The biggest event of the month."],
    ask: ["금리 인하가 뭔지 쉽게 설명해줘", "Explain rate cuts simply"],
  },
];

const week = [
  { d: ["월", "M"], win: 2, loss: 0 },
  { d: ["화", "T"], win: 1, loss: 1 },
  { d: ["수", "W"], win: 0, loss: 2 },
  { d: ["목", "T"], win: 2, loss: 1 },
  { d: ["금", "F"], win: 1, loss: 0 },
  { d: ["토", "S"], win: 0, loss: 1 },
  { d: ["일", "S"], win: 0, loss: 0 },
] as const;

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
  const { ask, go, name } = useApp();
  const pos = s.positions[0];
  const date = new Date().toLocaleDateString(locale(), { month: "long", day: "numeric", weekday: "long" });
  const watch: TokenId[] = ["BTC", "ETH", "BNB", "SOL"];
  const maxDay = Math.max(...week.map((w) => w.win + w.loss), 1);

  const todo: { icon: React.ReactNode; title: string; sub: string; onClick: () => void; hot?: boolean }[] = [
    {
      icon: <IconAlarm size={18} />,
      title: t("22:30 미국 물가 발표", "US inflation at 10:30 PM"),
      sub: pos ? t(`${pos.symbol} 롱이 열려 있어요. 발표 직후 변동에 주의하세요.`, `Your ${pos.symbol} long is open. Watch the minutes after the release.`) : t("발표 직후 변동이 커질 수 있어요.", "Moves can be sharp right after."),
      onClick: () => ask(t("오늘 밤 물가 발표 일정 알려줘", "Tell me about tonight's inflation release")),
      hot: true,
    },
  ];
  if (pos) {
    const d = liqDistance(pos, s.price(pos.symbol));
    todo.push({
      icon: <IconTrend size={18} />,
      title: t(`${pos.symbol} 롱 청산가까지 ${d.toFixed(1)}%`, `${pos.symbol} long is ${d.toFixed(1)}% from liquidation`),
      sub: t("증거금을 넣거나 일부를 정리할 수 있어요.", "You can add margin or close part of it."),
      onClick: () => ask(t(`${pos.symbol} 롱 청산 위험 알려줘`, `How close is my ${pos.symbol} long to liquidation?`)),
    });
  }
  if (s.allowances) todo.push({
    icon: <IconLock size={18} />,
    title: t("무제한 토큰 권한 1건이 열려 있어요", "1 unlimited token permission is open"),
    sub: t("어제 연결한 사이트예요. 닫아두는 게 안전해요.", "From a site you connected yesterday. Safer closed."),
    onClick: () => ask(t("열려 있는 무제한 토큰 권한 회수해줘", "Revoke the open unlimited token permission")),
  });
  if (!s.hasRule("cooldown")) {
    todo.push({
      icon: <IconShield size={18} />,
      title: t("손실 직후 재진입이 반복되고 있어요", "You keep re-entering right after a loss"),
      sub: t("30분 멈춤 규칙으로 막아둘 수 있어요.", "A 30-minute pause rule can stop it."),
      onClick: () => ask(t("손실 나면 30분 동안 주문 막아줘", "Block orders for 30 minutes after a loss")),
    });
  }

  return (
    <div className="page">
      <div className="page-head">
        <p className="eyebrow">{date}</p>
        <h1>{t(`${name}님, 오늘 밤에 큰 발표가 있어요`, `${name}, a big release lands tonight`)}</h1>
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
                  <small>{x.sub}</small>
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
                  <div className="cal-note">{tx(e.plain)}</div>
                </div>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="section">
        <div className="section-row">
          <h2 className="section-title">{t("지켜보는 종목", "Watchlist")}</h2>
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
          <small className="muted">{pos ? t(`${pos.symbol} 롱 · 8시간마다 ${(pos.funding * 100).toFixed(2)}%`, `${pos.symbol} long · ${(pos.funding * 100).toFixed(2)}% every 8h`) : t("열린 포지션 없음", "No open positions")}</small>
        </div>
      </section>

      <section className="section">
        <div className="section-row">
          <h2 className="section-title">{t("지난주 나의 매매", "Your trading last week")}</h2>
          <button className="link" onClick={() => ask(t("내 최근 매매 습관 분석해줘", "Analyze my recent trading habits"))}>
            {t("자세히", "Details")}
          </button>
        </div>
        <div className="card flat">
          <div className="stats">
            <div>
              <b>11</b>
              <span>{t("거래", "Trades")}</span>
            </div>
            <div>
              <b>55%</b>
              <span>{t("승률", "Win rate")}</span>
            </div>
            <div>
              <b className="down">2</b>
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
                <span>{tx(w.d)}</span>
              </div>
            ))}
          </div>
          <p className="tip">
            {t("손실 직후 30분 안에 다시 들어간 거래가 두 번 있었어요. 둘 다 손실이었어요.", "Twice you re-entered within 30 minutes of a loss. Both trades lost.")}
          </p>
          {!s.hasRule("cooldown") ? (
            <button className="btn is-soft wide" onClick={() => ask(t("손실 나면 30분 동안 주문 막아줘", "Block orders for 30 minutes after a loss"))}>
              <IconShield size={17} /> {t("규칙으로 막아두기", "Lock it out with a rule")}
            </button>
          ) : (
            <button className="btn is-soft wide" onClick={() => go("rules")}>
              <IconShield size={17} /> {t("멈춤 규칙이 지키는 중", "Pause rule is active")}
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
