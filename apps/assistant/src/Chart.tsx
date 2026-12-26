import type { ChartMark } from "@banns/agent/market";
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { fetchEvidence, intervals, type Candle, type ChartView, type Evidence, type Interval } from "@banns/agent/market";
import { Change } from "./cards";
import { locale, t } from "./i18n";
import { standalone } from "./night/client";
import { Segmented } from "./ui";

const COUNT = 60;
const TOP = 10, GAP = 14, VOLUME = 34, FOOT = 20, AXIS = 58;
export const price = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: n >= 1000 ? 0 : n >= 10 ? 2 : 4 });

/** Real Binance spot candles: price, volume, the last 20-bar range, and a line at a price that was named. */
/** A price drawn across the chart. */
export type Line = { price: number; kind: "entry" | "stop" | "level" | "bid" | "ask" | "liq"; label?: string };
/** $11.6M, $840K: an amount of dollars resting or at stake at a price. */
const short = (usd: number) => "$" + (usd >= 1e9 ? (usd / 1e9).toFixed(1) + "B" : usd >= 1e6 ? (usd / 1e6).toFixed(usd >= 9.95e6 ? 0 : 1) + "M" : Math.round(usd / 1e3) + "K");
export type Mark = { at: number; price: number; up: boolean; label?: string };
type Extra = {
  /** Candles from the test exchange the wallet trades on, so a line sits where the order is. */
  source?: "aster";
  lines?: Line[];
  /** The stretch between two prices, shaded: what is at stake. */
  zone?: [number, number];
  /** Where a trade went in and came out. */
  marks?: Mark[];
  /** Dragging up and down on the chart names a price. */
  onPick?: (price: number) => void;
  /** Without the timeframe switch. */
  plain?: boolean;
};
export function Chart({ symbol, interval: first, level, levels, source, lines, zone, marks, onPick, plain }: ChartView & Extra) {
  const [interval, setInterval] = useState<Interval>(first);
  const [data, setData] = useState<Evidence>();
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [round, again] = useState(0);
  useEffect(() => {
    if (standalone) return setState("failed");
    let live = true;
    setState("loading");
    fetchEvidence(symbol, interval, fetch, Date.now, COUNT, source).then(
      (x) => { if (live) { setData(x); setState("ready"); } },
      () => live && setState("failed"));
    return () => { live = false; };
  }, [symbol, interval, round, source]);
  // A chart that orders are placed against keeps up with the price.
  useEffect(() => {
    if (!source) return;
    const id = window.setInterval(() => !document.hidden && again((n) => n + 1), 30_000);
    return () => window.clearInterval(id);
  }, [source]);
  // Walls of resting orders and liquidation zones, named in a word and an amount.
  // On the chart they are lines with a price tag; what each one is, is written underneath in full size.
  const named: Line[] = (levels ?? []).map((m) => ({ price: m.price, kind: m.kind === "bid" || m.kind === "ask" ? m.kind : "liq" }));
  const now = data && (data.open ?? data.bars[data.bars.length - 1]).close;
  const rows = [...(levels ?? [])].sort((a, b) => b.price - a.price);
  const name = (k: ChartMark["kind"]) => k === "bid" ? t("매수벽", "Bids") : k === "ask" ? t("매도벽", "Asks")
    : k === "longs" ? t("롱 청산", "Long liq.") : k === "shorts" ? t("숏 청산", "Short liq.")
    : k === "longsEst" ? t("롱 청산 추정", "Long liq. est.") : t("숏 청산 추정", "Short liq. est.");
  const row = (m: ChartMark) => <li key={m.kind + m.price} className={"is-" + (m.kind === "bid" || m.kind === "ask" ? m.kind : "liq")}>
    <b>{name(m.kind)}</b><span>{price(m.price)}</span>{now ? <span>{(m.price > now ? "+" : "−") + Math.abs((m.price / now - 1) * 100).toFixed(1)}%</span> : <span/>}<em>{short(m.amount)}</em>
  </li>;
  const all = [...(level === undefined ? [] : [{ price: level, kind: "level" as const }]), ...named, ...(lines ?? [])];
  const coin = symbol.replace(/USDT$/, "");
  return <figure className={"chart" + (state === "loading" && data ? " is-loading" : "")}>
    {data ? <Plot key={symbol} coin={coin} data={data} lines={all} zone={zone} marks={marks} onPick={onPick} tall={rows.length > 0}/> : state === "failed" ? <p role="alert" className="chart-lost">
      {standalone ? t("차트는 온라인 앱에서 볼 수 있어요.", "Charts are available in the online app.") : t("시세를 불러오지 못했어요.", "Could not load prices.")}
      {!standalone && <button className="link" onClick={() => again((n) => n + 1)}>{t("다시 시도", "Retry")}</button>}
    </p> : <div className="chart-wait" role="status" aria-label={t("차트를 그리는 중", "Drawing the chart")}/>}
    {rows.length > 0 && data && <ul className="chart-levels">
      {rows.filter((m) => !now || m.price > now).map(row)}
      {now && <li className="is-now"><b>{t("현재", "Now")}</b><span>{price(now)}</span><span/><em/></li>}
      {rows.filter((m) => now && m.price <= now).map(row)}
    </ul>}
    {!plain && <Segmented<Interval> label={t("봉 간격", "Timeframe")} value={interval} onChange={setInterval}
      options={[["15m", t("15분", "15m")], ["1h", t("1시간", "1h")], ["4h", t("4시간", "4h")], ["1d", t("일", "1D")]]}/>}
  </figure>;
}

export function Plot({ coin, data, lines = [], zone, marks = [], onPick, tall }: {
  coin: string; data: Evidence; lines?: Line[]; zone?: [number, number]; marks?: Mark[]; onPick?: (price: number) => void;
  /** More room for the price, when there are several lines to tell apart. */
  tall?: boolean;
}) {
  const PRICE = tall ? 290 : 176, HEIGHT = TOP + PRICE + GAP + VOLUME + FOOT;
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [at, setAt] = useState<number | null>(null);
  const help = useId();
  useLayoutEffect(() => {
    const el = box.current!;
    const fit = () => setWidth(el.clientWidth);
    fit();
    const o = new ResizeObserver(fit);
    o.observe(el);
    return () => o.disconnect();
  }, []);
  const bars: Candle[] = data.open ? [...data.bars, data.open] : data.bars;
  const last = bars[bars.length - 1];
  const f = data.facts;
  const daily = f.interval === "1d";
  const inner = Math.max(1, width - AXIS), step = inner / bars.length, body = Math.max(1.5, Math.min(9, step - 2));
  let high = Math.max(...bars.map((b) => b.high)), low = Math.min(...bars.map((b) => b.low));
  // A named price is drawn when it is near enough not to flatten the candles.
  const span = high - low || high * 0.01;
  // An entry or a stop is always in view: it is what the chart is being looked at for.
  // An entry and a stop are always in view. A wall or a liquidation zone is, up to three spans away.
  const reach = (l: Line) => (l.kind === "entry" || l.kind === "stop" ? Infinity : l.kind === "level" ? 1 : 3) * span;
  const drawn = lines.filter((l) => l.price < high + reach(l) && l.price > low - reach(l));
  for (const l of drawn) { high = Math.max(high, l.price); low = Math.min(low, l.price); }
  // A mark sits on the candle of its moment. One from before the first candle is left out.
  const placedMarks = marks.flatMap((m) => {
    if (m.at < bars[0].at) return [];
    let i = bars.length - 1;
    while (bars[i].at > m.at) i--;
    return [{ ...m, i }];
  });
  for (const m of placedMarks) { high = Math.max(high, m.price); low = Math.min(low, m.price); }
  const pad = (high - low || high * 0.01) * 0.05;
  high += pad; low -= pad;
  const y = (n: number) => TOP + ((high - n) / (high - low)) * PRICE;
  const x = (i: number) => (i + 0.5) * step;
  const most = Math.max(1, ...bars.map((b) => b.volume));
  const base = TOP + PRICE + GAP + VOLUME;
  // Lines close together share the room for one name: the first of them keeps it.
  const named = new Set<Line>();
  for (const l of drawn) if (l.label && [...named].every((o) => Math.abs(y(o.price) - y(l.price)) >= 17)) named.add(l);
  const ticks = niceTicks(low, high, 4).filter((n) => [last.close, ...drawn.map((l) => l.price)].every((p) => Math.abs(y(p) - y(n)) > 15));
  const when = (b: Candle, full = false) => new Date(b.at).toLocaleString(locale(), full
    ? daily ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }
    : f.interval === "15m" ? { hour: "2-digit", minute: "2-digit" } : { month: "numeric", day: "numeric" });
  const seen = at === null ? undefined : bars[at];
  const shown = seen ?? last;
  const change = seen ? (seen.close / seen.open - 1) * 100 : (last.close / bars[0].open - 1) * 100;
  // A change is a figure over a stretch of time: without the stretch it reads as today's.
  const hours = (bars.length * intervals[f.interval as Interval]) / 3600_000;
  const over = hours < 36 ? t(`${Math.round(hours)}시간`, `${Math.round(hours)}h`) : t(`${Math.round(hours / 24)}일`, `${Math.round(hours / 24)}d`);
  const point = (e: PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    if (onPick) {
      if (e.buttons || e.type === "pointerdown") onPick(high - ((e.clientY - r.top - TOP) / PRICE) * (high - low));
      return;
    }
    setAt(Math.max(0, Math.min(bars.length - 1, Math.floor((e.clientX - r.left) / step))));
  };
  const keys = (e: KeyboardEvent) => {
    const by = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
    const stop = onPick && lines.find((l) => l.kind === "stop");
    if (stop && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault();
      return onPick(stop.price + (e.key === "ArrowUp" ? 1 : -1) * last.close * 0.001);
    }
    if (e.key === "Escape") return setAt(null);
    if (!by) return;
    e.preventDefault();
    setAt((n) => Math.max(0, Math.min(bars.length - 1, (n ?? bars.length) + by)));
  };
  const tag = (n: number, className: string, at = y(n)) => <g key={className + n} className={"chart-tag " + className} transform={`translate(${inner + 4},${Math.max(9, Math.min(TOP + PRICE, at))})`}>
    <rect x="0" y="-9" width={AXIS - 4} height="18" rx="5"/><text x={(AXIS - 4) / 2} y="4" textAnchor="middle">{price(n)}</text>
  </g>;
  // Tags that would sit on each other step apart, the nearest to the price first.
  const placed: number[] = [y(last.close)];
  const tagAt = (n: number) => {
    let at = y(n);
    for (const p of [...placed].sort((a, b) => Math.abs(a - at) - Math.abs(b - at)))
      if (Math.abs(at - p) < 20) at = at >= p ? p + 20 : p - 20;
    placed.push(at);
    return at;
  };
  return <>
    <figcaption>
      <span>{coin}{seen && <small> · {when(seen, true)}</small>}</span>
      <b>${price(shown.close)}</b>
      {seen ? <small className="chart-ohlc">{t("시", "O")} {price(seen.open)} · {t("고", "H")} {price(seen.high)} · {t("저", "L")} {price(seen.low)}</small>
        : <small><Change value={change}/> · {over}</small>}
    </figcaption>
    <div className={"chart-plot" + (onPick ? " is-pick" : "")} style={{ height: HEIGHT }} ref={box} tabIndex={0} role="img" onPointerMove={point} onPointerDown={point} onPointerLeave={() => setAt(null)} onKeyDown={keys} onBlur={() => setAt(null)}
      aria-label={t(`${coin} 봉 차트. 지금 ${price(last.close)}달러, 보이는 구간 고점 ${price(Math.max(...bars.map((b) => b.high)))}, 저점 ${price(Math.min(...bars.map((b) => b.low)))}.`,
        `${coin} candles. Now $${price(last.close)}, high ${price(Math.max(...bars.map((b) => b.high)))}, low ${price(Math.min(...bars.map((b) => b.low)))}.`)} aria-describedby={help}>
      <span id={help} className="sr-only">{t("좌우 화살표로 봉을 하나씩 볼 수 있어요.", "Use the left and right arrows to read each candle.")}</span>
      {width > 0 && <svg width={width} height={HEIGHT} aria-hidden="true">
        {ticks.map((n) => <g key={n} className="chart-grid"><path d={`M0 ${y(n)}H${inner}`}/><text x={inner + 4 + (AXIS - 4) / 2} y={y(n) + 4} textAnchor="middle">{price(n)}</text></g>)}
        {[0.12, 0.5, 0.88].map((p) => { const i = Math.round(p * (bars.length - 1)); return <text key={p} className="chart-date" x={x(i)} y={HEIGHT - 5} textAnchor="middle">{when(bars[i])}</text>; })}
        {bars.map((b, i) => {
          const up = b.close >= b.open, top = y(Math.max(b.open, b.close));
          return <g key={b.at} className={(up ? "is-up" : "is-down") + (b === data.open ? " is-open" : "") + (at !== null && at !== i ? " is-dim" : "")}>
            <rect x={x(i) - 0.6} width="1.2" y={y(b.high)} height={Math.max(1, y(b.low) - y(b.high))}/>
            <rect x={x(i) - body / 2} width={body} rx={Math.min(1.5, body / 4)} y={top} height={Math.max(1.5, y(Math.min(b.open, b.close)) - top)}/>
            <rect className="chart-volume" x={x(i) - body / 2} width={body} rx={Math.min(1.5, body / 4)} y={base - (VOLUME * b.volume) / most} height={(VOLUME * b.volume) / most}/>
          </g>;
        })}
        <path className="chart-now" d={`M0 ${y(last.close)}H${inner}`}/>
        {zone && <rect className="chart-zone" x={inner * 0.62} width={inner * 0.38} y={Math.min(y(zone[0]), y(zone[1]))} height={Math.abs(y(zone[0]) - y(zone[1]))}/>}
        {placedMarks.map((m) => { const at = m.up ? y(bars[m.i].low) + 6 : y(bars[m.i].high) - 6, d = m.up ? 1 : -1;
          return <g key={m.at} className="chart-mark"><path d={`M${x(m.i)} ${at}l-6 ${10 * d}h12z`}/>{m.label && <text x={Math.max(22, Math.min(inner - 22, x(m.i)))} y={at + (m.up ? 25 : -15)} textAnchor="middle">{m.label}</text>}</g>; })}
        {drawn.map((l) => <g key={l.kind + l.price} className={"chart-line is-" + l.kind}><path d={`M0 ${y(l.price)}H${inner}`}/>{named.has(l) && <text x="4" y={y(l.price) - 6}>{l.label}</text>}</g>)}
        {at !== null && <path className="chart-cross" d={`M${x(at)} ${TOP}V${base}`}/>}
        {tag(last.close, "is-now")}
        {/* Two prices close together: the named one steps aside, but is never left out. */}
        {drawn.map((l) => tag(l.price, "is-" + l.kind, tagAt(l.price)))}
      </svg>}
    </div>
  </>;
}

/** Round prices inside the range, about `count` of them. */
function niceTicks(low: number, high: number, count: number) {
  const raw = (high - low) / count, unit = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * unit).find((s) => s >= raw)!;
  const out: number[] = [];
  for (let n = Math.ceil(low / step) * step; n <= high; n += step) out.push(Number(n.toPrecision(12)));
  return out;
}
