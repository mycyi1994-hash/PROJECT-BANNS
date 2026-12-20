import { useState } from "react";
import { fetchEvidence, intervals, type Evidence, type Interval } from "@banns/agent/market";
import { useApp } from "./app-context";
import { t, locale } from "./i18n";
import { IconRefresh } from "./icons";
import { standalone } from "./night/client";

function Bars({ bars }: Pick<Evidence,"bars">) {
  const high = Math.max(...bars.map(b => b.high)), low = Math.min(...bars.map(b => b.low));
  const y = (n: number) => 9 + (high - n) * 99 / (high - low || 1);
  const max = Math.max(1, ...bars.map(b => b.volume));
  return <svg viewBox="0 0 420 156" role="img" aria-label={t("마감된 캔들 21개와 거래량", "21 closed candles and volume")}>
    {[10, 59, 108].map(n => <path key={n} d={"M0 " + n + "h420"} stroke="var(--line)" strokeDasharray="4 4"/>)}
    {bars.map((b,i) => <g key={b.at} transform={"translate(" + (i*20+10) + ",0)"} fill={b.close >= b.open ? "var(--up-ink)" : "var(--down-ink)"}>
      <title>{new Date(b.at).toISOString()} · {b.open} / {b.high} / {b.low} / {b.close}</title>
      <rect x="-0.8" width="1.6" y={y(b.high)} height={Math.max(1,y(b.low)-y(b.high))}/>
      <rect x="-5" width="10" y={y(Math.max(b.open,b.close))} height={Math.max(2,Math.abs(y(b.open)-y(b.close)))}/>
      <rect x="-5" width="10" y={153-32*b.volume/max} height={32*b.volume/max} opacity=".45"/>
    </g>)}
  </svg>;
}

export function MarketCheck() {
  const { ask } = useApp();
  const [symbol, setSymbol] = useState("BTCUSDT");
  const [interval, setInterval] = useState<Interval>("1h");
  const [data, show] = useState<Evidence>();
  const [state, set] = useState<"idle" | "busy" | "error">("idle");
  async function check() {
    show(undefined);
    set("busy");
    try { show(await fetchEvidence(symbol, interval)); set("idle"); }
    catch { set("error"); }
  }
  const f = data?.facts;
  return <section className="market-check">
    <h2>{t("돌파 근거 확인", "Test a breakout")}</h2>
    <p>{t("마지막 종가와 거래량을 직전 20개 봉과 비교해요.", "Compare the last close and volume with the previous 20 candles.")}</p>
    <div className="market-input">
      <select disabled={state==="busy"} aria-label={t("마켓", "Market")} value={symbol} onChange={e => { setSymbol(e.target.value); show(undefined); set("idle"); }}>
        {["BTC","ETH","BNB","SOL","XRP"].map(x => <option key={x} value={x+"USDT"}>{x}/USDT</option>)}
      </select>
      <select disabled={state==="busy"} aria-label={t("봉 간격", "Timeframe")} value={interval} onChange={e => {setInterval(e.target.value as Interval); show(undefined); set("idle");}}>
        {Object.keys(intervals).map(x => <option key={x}>{x}</option>)}
      </select>
      <button className="btn is-yellow" disabled={standalone || state==="busy"} onClick={check}>
        <IconRefresh size={16}/>{state==="busy" ? "…" : t("조회", "Check")}
      </button>
    </div>
    {standalone && <p>{t("공개 시세는 온라인 앱에서만 조회할 수 있어요.", "Public data is available in the online app.")}</p>}
    {state==="error" && <p role="alert">{t("마감된 봉을 확인할 수 없어요. 잠시 후 다시 시도해 주세요.", "Could not verify the closed candles. Try again later.")}</p>}
    {data && f && <div className="market-result">
      <Bars bars={data.bars}/>
      <b>{t("종가", "Close")} {f.close} USDT · {t("거래량", "Volume")} {f.volumeVs20Average === null ? "—" : f.volumeVs20Average+"×"}</b>
      <p>{t("이전 범위", "Prior range")} {f.previous20Low} – {f.previous20High} USDT</p>
      <p>{f.rejectedHigh ? t("고점은 넘어섰지만 종가는 이전 고점 아래 또는 같은 가격이에요.", "The high broke the range, but the close did not hold above it.") :
        f.rejectedLow ? t("저점은 밑돌았지만 종가는 이전 저점 이상이에요.", "The low undercut the range, but the close was back at or above the old low.") :
        f.range === "above" ? t("이전 고점 위에서 마감했어요.", "The candle closed above the previous high.") :
        f.range === "below" ? t("이전 저점 아래에서 마감했어요.", "The candle closed below the previous low.") :
        t("이전 범위 안에서 마감했어요.", "The candle closed inside the range.")}</p>
      <small>Binance Spot · {new Date(f.closedAt).toLocaleString(locale())}</small>
      <button className="btn is-soft wide" onClick={() => ask(t(
        `${symbol} 현물 ${interval} 봉의 돌파 가설을 반박해 줘. 최근 마감 봉의 종가와 거래량을 확인하고 다른 해석도 알려줘.`,
        `Challenge the breakout thesis on ${symbol} spot ${interval}. Check the latest closed candle and volume and give an alternative explanation.`))}>
        {t("반스와 반대 근거 검토", "Explore the counterargument")}
      </button>
    </div>}
    {!data && <small>Binance Spot · {t("공개 시세", "Public market data")}</small>}
  </section>;
}
