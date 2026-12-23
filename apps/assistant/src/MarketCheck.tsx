import { useEffect, useState } from "react";
import { fetchEvidence, intervals, type Evidence, type Interval } from "@banns/agent/market";
import { useApp } from "./app-context";
import { t, locale } from "./i18n";
import { Segmented } from "./ui";
import { Plot, price } from "./Chart";
import { standalone } from "./night/client";

export function MarketCheck() {
  const { ask } = useApp();
  const [symbol, setSymbol] = useState("BTCUSDT");
  const [interval, setInterval] = useState<Interval>("1h");
  const [data, show] = useState<Evidence>();
  const [failed, fail] = useState(false);
  const [round, again] = useState(0);
  useEffect(() => {
    if (standalone) return;
    let live = true;
    show(undefined);
    fail(false);
    fetchEvidence(symbol, interval, fetch, Date.now, 60).then((x) => live && show(x), () => live && fail(true));
    return () => { live = false; };
  }, [symbol, interval, round]);
  const f = data?.facts;
  return <section className="market-check">
    <Segmented label={t("마켓", "Market")} value={symbol} onChange={setSymbol} options={["BTC","ETH","BNB","SOL","XRP"].map(x => [x+"USDT", x])}/>
    <Segmented<Interval> label={t("봉 간격", "Timeframe")} value={interval} onChange={setInterval} options={(Object.keys(intervals) as Interval[]).map(x => [x, x])}/>
    {standalone && <p>{t("온라인 앱에서만 볼 수 있어요.", "Available in the online app.")}</p>}
    {failed && <p role="alert">{t("시세를 불러오지 못했어요.", "Could not load prices.")} <button className="link" onClick={() => again(n => n + 1)}>{t("다시 시도", "Retry")}</button></p>}
    {!data && !failed && !standalone && <div className="market-wait" role="status" aria-label={t("불러오는 중", "Loading")}/>}
    {data && f && <div className="market-result">
      <figure className="chart"><Plot coin={symbol.replace("USDT", "")} data={data}/></figure>
      <b>{t("종가", "Close")} ${price(f.close)} · {t("거래량", "Volume")} {f.volumeVs20Average === null ? "—" : f.volumeVs20Average+"×"}</b>
      <p>{t("이전 범위", "Prior range")} ${price(f.previous20Low)} – ${price(f.previous20High)}</p>
      <p>{f.rejectedHigh ? t("고점은 넘어섰지만 종가는 이전 고점 아래 또는 같은 가격이에요.", "The high broke the range, but the close did not hold above it.") :
        f.rejectedLow ? t("저점은 밑돌았지만 종가는 이전 저점 이상이에요.", "The low undercut the range, but the close was back at or above the old low.") :
        f.range === "above" ? t("이전 고점 위에서 마감했어요.", "The candle closed above the previous high.") :
        f.range === "below" ? t("이전 저점 아래에서 마감했어요.", "The candle closed below the previous low.") :
        t("이전 범위 안에서 마감했어요.", "The candle closed inside the range.")}</p>
      <small>Binance Spot · {new Date(f.closedAt).toLocaleString(locale())}</small>
      <button className="btn is-soft wide" onClick={() => ask(t(
        `${symbol} 현물 ${interval} 봉의 돌파 가설을 반박해 줘. 최근 마감 봉의 종가와 거래량을 확인하고 다른 해석도 알려줘.`,
        `Challenge the breakout thesis on ${symbol} spot ${interval}. Check the latest closed candle and volume and give an alternative explanation.`))}>
        {t("반대 근거 듣기", "Hear the other side")}
      </button>
    </div>}
  </section>;
}
