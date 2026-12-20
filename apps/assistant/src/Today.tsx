import { useApp } from "./app-context";
import { Change } from "./cards";
import { IconChevronRight, IconLock, IconShield, IconTrend } from "./icons";
import { locale, t, tx, usd, type Bi } from "./i18n";
import { liqDistance, type TokenId } from "./model";
import { useJournal, weekStats } from "./journal";
import { useStore } from "./store";
import { Spark, Stars, TokenIcon } from "./ui";
import { multiUser, remote } from "./night/client";
import { ServerHome } from "./Account";

const events: { when: Bi; inHours: number; title: Bi; level: 1 | 2 | 3; ask: Bi }[] = [
  {
    when: ["오늘 22:30", "Today 10:30 PM"],
    inHours: 3,
    title: ["미국 물가 발표 (CPI)", "US inflation (CPI)"],
    level: 3,
    ask: ["오늘 밤 물가 발표 일정 알려줘", "Tell me about tonight's inflation release"],
  },
  {
    when: ["내일 03:00", "Tmrw 3:00 AM"],
    inHours: 8,
    title: ["미국 30년물 국채 입찰", "US 30-year bond auction"],
    level: 1,
    ask: ["국채 입찰이 뭔지 쉽게 설명해줘", "Explain bond auctions simply"],
  },
  {
    when: ["12/17 04:00", "Dec 17 4:00 AM"],
    inHours: 150,
    title: ["미국 금리 결정 (FOMC)", "US rate decision (FOMC)"],
    level: 3,
    ask: ["금리 인하가 뭔지 쉽게 설명해줘", "Explain rate cuts simply"],
  },
];



export function Today() {
  const s = useStore();
  const { ask } = useApp();
  const pos = s.positions[0];
  const date = new Date().toLocaleDateString(locale(), { month: "long", day: "numeric", weekday: "long" });
  const watch: TokenId[] = ["BTC", "ETH", "BNB", "SOL"];
  const stats = weekStats(useJournal());

  const todo: { icon: React.ReactNode; title: string; onClick: () => void }[] = [];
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

      {multiUser && <ServerHome />}
      {remote && !multiUser && <p>{t("브리핑은 다중 사용자 서버에서 지원해요.", "Briefings require a multi-user server.")}</p>}

      {/* On a real server the sample position and calendar would read as the user's own: leave them out. */}
      {!remote && todo.length > 0 && <section className="section">
        <h2 className="section-title">{t("오늘 챙길 것", "Needs your attention")}</h2>
        <ul className="todo">
          {todo.map((x) => (
            <li key={x.title}>
              <button onClick={x.onClick}>
                <span className="todo-icon">{x.icon}</span>
                <span className="todo-text">
                  <b>{x.title}</b>
                </span>
                <IconChevronRight size={17} />
              </button>
            </li>
          ))}
        </ul>
      </section>}

      {!remote && <section className="section">
        <h2 className="section-title">{t("다가오는 일정", "Coming up")}</h2>
        <ul className="events">
          {events.map((e) => (
            <li key={e.title[0]}>
              <button onClick={() => ask(tx(e.ask))}>
                <div className="event-when">
                  <b>{tx(e.when)}</b>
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
      </section>}

      {!remote && <section className="section">
        <h2 className="section-title">{t("관심 종목", "Watchlist")}</h2>
        <ul className="rows">
          {watch.map((tk) => {
            const m = s.market[tk];
            return (
              <li key={tk}>
                <button className="row" onClick={() => ask(t(`${tk} 지금 어때?`, `How is ${tk} doing?`))}>
                  <TokenIcon token={tk} size={36} />
                  <span className="row-text">
                    <b>{tk}</b>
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
      </section>}

    </div>
  );
}
