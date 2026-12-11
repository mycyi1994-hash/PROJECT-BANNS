const events = [
  { time: "오늘 22:30", title: "미국 물가 발표 (CPI)", level: 3, plain: "물가가 높게 나오면 금리 인하가 늦어질 수 있어요." },
  { time: "내일 03:00", title: "미국 30년물 국채 입찰", level: 1, plain: "장기 금리 방향을 보는 이벤트예요." },
  { time: "12월 17일 04:00", title: "미국 금리 결정 (FOMC)", level: 3, plain: "이번 달 가장 큰 일정이에요." },
];

const watch = [
  { name: "BTC", price: "$87,420", change: 2.4, points: [8, 9, 7, 10, 12, 11, 14, 13, 16, 18] },
  { name: "ETH", price: "$3,112", change: -1.1, points: [14, 13, 15, 12, 11, 12, 10, 11, 9, 10] },
  { name: "NVDA", price: "$181.30", change: 0.8, points: [9, 10, 9, 11, 10, 12, 12, 13, 12, 14] },
];

function Spark({ points, up }: { points: number[]; up: boolean }) {
  const max = Math.max(...points);
  const min = Math.min(...points);
  const d = points
    .map((v, i) => `${i === 0 ? "M" : "L"}${(i / (points.length - 1)) * 100},${28 - ((v - min) / (max - min || 1)) * 24}`)
    .join(" ");
  return (
    <svg viewBox="0 0 100 30" className="spark" preserveAspectRatio="none" aria-hidden="true">
      <path d={d} fill="none" stroke={up ? "var(--up)" : "var(--down)"} strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function Briefing({ onAsk }: { onAsk: (q: string) => void }) {
  return (
    <div className="page">
      <div className="page-head">
        <p className="eyebrow">12월 11일 목요일 · 오전 8:00 브리핑</p>
        <h1>오늘 밤에 큰 발표가 있어요</h1>
        <p className="muted">시장이 크게 움직일 수 있는 일정과, 지켜보고 있는 종목을 정리했어요.</p>
      </div>

      <section className="card">
        <div className="card-head">
          <span>다가오는 일정</span>
          <button className="link" onClick={() => onAsk("오늘 밤 중요한 경제 일정 알려줘")}>
            물어보기
          </button>
        </div>
        <ul className="event-list">
          {events.map((e) => (
            <li key={e.title}>
              <span className="cal-time">{e.time}</span>
              <div>
                <div className="cal-title">
                  {e.title}
                  <span className="stars">
                    {"★".repeat(e.level)}
                    <span className="stars-off">{"★".repeat(3 - e.level)}</span>
                  </span>
                </div>
                <div className="cal-note">{e.plain}</div>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="card">
        <div className="card-head">
          <span>지켜보는 종목</span>
          <span className="muted">24시간</span>
        </div>
        <ul className="watch">
          {watch.map((w) => (
            <li key={w.name}>
              <button onClick={() => onAsk(`${w.name} 지금 어때?`)}>
                <span className="watch-name">{w.name}</span>
                <Spark points={w.points} up={w.change >= 0} />
                <span className="watch-price">{w.price}</span>
                <span className={`watch-chg ${w.change >= 0 ? "up" : "down"}`}>
                  {w.change >= 0 ? "+" : ""}
                  {w.change}%
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="card">
        <div className="card-head">
          <span>지난주 나의 매매</span>
          <button className="link" onClick={() => onAsk("내 최근 매매 습관 분석해줘")}>
            자세히
          </button>
        </div>
        <div className="stats">
          <div>
            <b>11</b>
            <span>거래</span>
          </div>
          <div>
            <b>55%</b>
            <span>승률</span>
          </div>
          <div>
            <b>2</b>
            <span>손실 직후 재진입</span>
          </div>
        </div>
        <p className="tip">손실 직후 30분 안에 다시 들어간 거래가 두 번 있었어요. 둘 다 손실이었어요.</p>
      </section>
    </div>
  );
}
