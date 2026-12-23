import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { fetchEvidence, intervals, type Candle, type ChartView, type Evidence, type Interval } from "@banns/agent/market";
import { Change } from "./cards";
import { locale, t } from "./i18n";
import { standalone } from "./night/client";
import { Segmented } from "./ui";

const COUNT = 60;
const TOP = 10, PRICE = 176, GAP = 14, VOLUME = 34, FOOT = 20, AXIS = 58;
const HEIGHT = TOP + PRICE + GAP + VOLUME + FOOT;
export const price = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: n >= 1000 ? 0 : n >= 10 ? 2 : 4 });

/** Real Binance spot candles: price, volume, the last 20-bar range, and a line at a price that was named. */
export function Chart({ symbol, interval: first, level }: ChartView) {
  const [interval, setInterval] = useState<Interval>(first);
  const [data, setData] = useState<Evidence>();
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [round, again] = useState(0);
  useEffect(() => {
    if (standalone) return setState("failed");
    let live = true;
    setState("loading");
    fetchEvidence(symbol, interval, fetch, Date.now, COUNT).then(
      (x) => { if (live) { setData(x); setState("ready"); } },
      () => live && setState("failed"));
    return () => { live = false; };
  }, [symbol, interval, round]);
  const coin = symbol.replace(/USDT$/, "");
  return <figure className={"chart" + (state === "loading" && data ? " is-loading" : "")}>
    {data ? <Plot key={symbol} coin={coin} data={data} level={level}/> : state === "failed" ? <p role="alert" className="chart-lost">
      {standalone ? t("차트는 온라인 앱에서 볼 수 있어요.", "Charts are available in the online app.") : t("시세를 불러오지 못했어요.", "Could not load prices.")}
      {!standalone && <button className="link" onClick={() => again((n) => n + 1)}>{t("다시 시도", "Retry")}</button>}
    </p> : <div className="chart-wait" role="status" aria-label={t("차트를 그리는 중", "Drawing the chart")}/>}
    <Segmented<Interval> label={t("봉 간격", "Timeframe")} value={interval} onChange={setInterval}
      options={[["15m", t("15분", "15m")], ["1h", t("1시간", "1h")], ["4h", t("4시간", "4h")], ["1d", t("일", "1D")]]}/>
  </figure>;
}

export function Plot({ coin, data, level }: { coin: string; data: Evidence; level?: number }) {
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
  const drawn = level !== undefined && level < high + span && level > low - span ? level : undefined;
  if (drawn !== undefined) { high = Math.max(high, drawn); low = Math.min(low, drawn); }
  const pad = (high - low || high * 0.01) * 0.05;
  high += pad; low -= pad;
  const y = (n: number) => TOP + ((high - n) / (high - low)) * PRICE;
  const x = (i: number) => (i + 0.5) * step;
  const most = Math.max(1, ...bars.map((b) => b.volume));
  const base = TOP + PRICE + GAP + VOLUME;
  const ticks = niceTicks(low, high, 4).filter((n) => [last.close, drawn].every((p) => p === undefined || Math.abs(y(p) - y(n)) > 15));
  const when = (b: Candle, full = false) => new Date(b.at).toLocaleString(locale(), full
    ? daily ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }
    : f.interval === "15m" ? { hour: "2-digit", minute: "2-digit" } : { month: "numeric", day: "numeric" });
  const hours = (bars.length * intervals[f.interval as Interval]) / 3600_000;
  const during = hours < 36 ? t(`${Math.round(hours)}시간 동안`, `in ${Math.round(hours)} hours`) : t(`${Math.round(hours / 24)}일 동안`, `in ${Math.round(hours / 24)} days`);
  const seen = at === null ? undefined : bars[at];
  const shown = seen ?? last;
  const change = seen ? (seen.close / seen.open - 1) * 100 : (last.close / bars[0].open - 1) * 100;
  const point = (e: PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    setAt(Math.max(0, Math.min(bars.length - 1, Math.floor((e.clientX - r.left) / step))));
  };
  const keys = (e: KeyboardEvent) => {
    const by = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
    if (e.key === "Escape") return setAt(null);
    if (!by) return;
    e.preventDefault();
    setAt((n) => Math.max(0, Math.min(bars.length - 1, (n ?? bars.length) + by)));
  };
  const tag = (n: number, className: string, at = y(n)) => <g className={"chart-tag " + className} transform={`translate(${inner + 4},${Math.max(9, Math.min(TOP + PRICE, at))})`}>
    <rect x="0" y="-9" width={AXIS - 4} height="18" rx="5"/><text x={(AXIS - 4) / 2} y="4" textAnchor="middle">{price(n)}</text>
  </g>;
  return <>
    <figcaption>
      <span>{coin}{seen && <small> · {when(seen, true)}</small>}</span>
      <b>${price(shown.close)}</b>
      {seen ? <small className="chart-ohlc">{t("시", "O")} {price(seen.open)} · {t("고", "H")} {price(seen.high)} · {t("저", "L")} {price(seen.low)}</small>
        : <small><Change value={change}/> · {during}</small>}
    </figcaption>
    <div className="chart-plot" ref={box} tabIndex={0} role="img" onPointerMove={point} onPointerDown={point} onPointerLeave={() => setAt(null)} onKeyDown={keys} onBlur={() => setAt(null)}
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
        {drawn !== undefined && <path className="chart-level" d={`M0 ${y(drawn)}H${inner}`}/>}
        {at !== null && <path className="chart-cross" d={`M${x(at)} ${TOP}V${base}`}/>}
        {tag(last.close, "is-now")}
        {/* Two prices close together: the named one steps aside, but is never left out. */}
        {drawn !== undefined && tag(drawn, "is-level", drawn >= last.close ? Math.min(y(drawn), y(last.close) - 20) : Math.max(y(drawn), y(last.close) + 20))}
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
