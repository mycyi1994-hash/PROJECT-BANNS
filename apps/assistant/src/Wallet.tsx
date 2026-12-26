import { useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { COINS, MAX_LEVERAGE, markPrice, plan, type Coin, type Order } from "@banns/agent/aster";
import { habits } from "@banns/agent/habits";
import { useApp } from "./app-context";
import { useBack } from "./back";
import { unlock, useLine } from "./bannsVoice";
import { Chart, type Line, type Mark } from "./Chart";
import type { Interval } from "@banns/agent/market";
import type { ClosedTrade } from "@banns/agent/habits";
import { Character } from "./Character";
import { IconChevronRight, IconMic } from "./icons";
import { getLang, mmss, t } from "./i18n";
import { cents, dollars, shortPrice, signed, trouble } from "./money";
import { standalone } from "./night/client";
import type { Speech } from "./speech";
import { Segmented, Sheet, SheetHead, Toggle } from "./ui";
import { setDraft, check, dropHeld, enter, fund, leave, letGo, readTrades, refresh, setGuard, spokenPause, useWallet, wake, wordFor, type Rest } from "./wallet-aster";

const sideName = (side: "long" | "short") => (side === "long" ? t("롱", "Long") : t("숏", "Short"));
const tone = (n: number) => (n < -0.005 ? "down" : n > 0.005 ? "up" : "");

/** Keeps the account read while a screen that shows it is open. */
function useAccount(every = 8000) {
  useEffect(() => {
    void refresh();
    const again = window.setInterval(() => !document.hidden && void refresh(), every);
    const seen = () => !document.hidden && void refresh();
    document.addEventListener("visibilitychange", seen);
    return () => { window.clearInterval(again); document.removeEventListener("visibilitychange", seen); };
  }, [every]);
}
/** The price orders are measured against, asked every few seconds. */
function useMark(coin: Coin) {
  const [at, set] = useState<{ coin: Coin; price: number }>();
  useEffect(() => {
    if (standalone) return;
    let on = true;
    const ask = () => { if (!document.hidden) void markPrice(coin).then((price) => on && price > 0 && set({ coin, price }), () => undefined); };
    ask();
    const id = window.setInterval(ask, 3000);
    return () => { on = false; window.clearInterval(id); };
  }, [coin]);
  return at?.coin === coin ? at.price : undefined;
}
/** The break that is running, and how long it still has. */
function useRest(): { rest: Rest; left: number } | undefined {
  const { rests } = useWallet(), rest = rests.at(-1);
  const [now, tick] = useState(Date.now);
  const on = !!rest && rest.until > now;
  useEffect(() => {
    tick(Date.now());
    if (!rest || rest.until <= Date.now()) return;
    const id = window.setInterval(() => tick(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [rest, on]);
  return on ? { rest, left: rest.until - now } : undefined;
}
function useFund() {
  const app = useApp(), { busy } = useWallet();
  const get = () => fund().then((n) => { if (n) app.toast(t(`연습 달러 ${dollars(n)}가 들어왔어요`, `${dollars(n)} of play money arrived`)); return n; }, (e) => void app.toast(trouble(e)));
  return { get, busy: !!busy, label: busy ? t("받는 중", "Getting it") : t("연습 달러 $1,000 받기", "Get $1,000 of play money") };
}

/** One line on the first screen: what is in the wallet, and what is open. */
export function WalletRow() {
  const app = useApp(), wallet = useWallet(), money = useFund();
  useAccount(15_000);
  if (standalone) return null;
  if (!wallet.funded) return <button className="wallet-row is-start" onClick={() => void money.get()} disabled={money.busy}>{money.label}</button>;
  const h = wallet.account?.holdings[0];
  return <button className="wallet-row" onClick={() => app.go("overview")}>
    <b>Banns Wallet</b>
    {wallet.account && <span>{dollars(wallet.account.equity)}</span>}
    {h && <em className={tone(h.pnl)}>{h.coin} {sideName(h.side)} {signed(h.pnl)}</em>}
    <IconChevronRight size={18}/>
  </button>;
}

/** The wallet at the top of the agent's screen: what there is, what is open, and the two ways on. */
export function WalletCard() {
  const app = useApp(), wallet = useWallet(), money = useFund();
  const [funding, setFunding] = useState(false);
  useAccount();
  if (standalone) return null;
  const a = wallet.account, h = a?.holdings[0];
  const lines: Line[] = h ? [{ kind: "entry", price: h.entry, label: t("진입", "Entry") }, ...(h.stop ? [{ kind: "stop" as const, price: h.stop, label: t("손절", "Stop") }] : [])] : [];
  return <section className="wallet-card">
    <span className="wallet-name">Banns Wallet <em>{t("연습", "Practice")}</em></span>
    {/* Until the balance has been read, no number stands in for it. */}
    <strong>{a ? dollars(a.equity) : wallet.funded ? "$" : "$0"}</strong>
    {a && tone(a.today) && <span className={"wallet-today " + tone(a.today)}>{signed(a.today)} {t("오늘", "today")}</span>}
    {h && <button className="wallet-pos" onClick={() => app.go("trade")}>
      <b>{h.coin} {sideName(h.side)} {h.leverage}x</b><em className={tone(h.pnl)}>{signed(h.pnl)}</em><IconChevronRight size={18}/>
    </button>}
    {h && <Chart symbol={h.coin + "USDT"} interval="15m" source="aster" plain lines={lines}/>}
    <div className="wallet-keys">
      <button className="btn is-ghost" onClick={() => setFunding(true)}>{t("입금", "Deposit")}</button>
      <button className="btn is-yellow" onClick={() => app.go("trade")}>{t("매매", "Trade")}</button>
    </div>
    <div className="set-row">
      <span className="set-label">{t("급할 때 막아서기", "Step in when I rush")}</span>
      <Toggle on={wallet.guard} onChange={() => setGuard(!wallet.guard)} label={t("급할 때 막아서기", "Step in when I rush")}/>
    </div>
    {funding && <Sheet label={t("입금", "Deposit")} onClose={() => setFunding(false)}>
      <SheetHead title={t("입금", "Deposit")} onClose={() => setFunding(false)}/>
      <div className="fund">
        <span>{t("연습 달러", "Play money")}</span><strong>$1,000</strong>
        <button className="btn is-yellow wide" disabled={money.busy} onClick={() => void money.get().then((n) => n && setFunding(false))}>{money.busy ? money.label : t("받기", "Get it")}</button>
      </div>
    </Sheet>}
  </section>;
}

/** Two decimals on a cheap coin, whole dollars on a dear one. */
const tidy = (n: number) => { const step = n >= 10_000 ? 10 : n >= 1000 ? 1 : n >= 100 ? 0.1 : 0.01; return Number((Math.round(n / step) * step).toFixed(2)); };
const STEP = { BTC: 0.001, ETH: 0.001, SOL: 0.01, BNB: 0.01 };

export function Trade({ speech, ownVoice, onTalk }: { speech: Speech; ownVoice: boolean; onTalk?: () => void }) {
  const app = useApp(), wallet = useWallet(), money = useFund(), rest = useRest(), line = useLine(speech, ownVoice);
  // An order laid out in the conversation arrives here to be looked at and changed.
  const [from] = useState(() => wallet.draft);
  useEffect(() => setDraft(), []);
  const [coin, setCoin] = useState<Coin>(wallet.held?.order.coin ?? from?.order.coin ?? wallet.account?.holdings[0]?.coin ?? "BTC");
  const price = useMark(coin);
  const held = wallet.account?.holdings.find((h) => h.coin === coin);
  const [side, setSide] = useState<"long" | "short">(from?.order.side ?? "long");
  const [usd, setUsd] = useState(from?.order.usd ?? 200), [leverage, setLeverage] = useState(from?.order.leverage ?? 3), [words, setWords] = useState(from?.words ?? "");
  const [mark, setStop] = useState<{ coin: Coin; at: number } | undefined>(from && { coin: from.order.coin, at: from.order.stop });
  useAccount();
  useEffect(() => void readTrades().catch(() => undefined), []);
  const over = useRef(!!rest);
  useEffect(() => {
    if (over.current && !rest) app.toast(t("10분 지났어요", "Ten minutes are up"));
    over.current = !!rest;
  }, [!rest]);
  const hold = wallet.held;
  // Leaving the page is letting the order go, unless they left to talk about it.
  const talking = useRef(false);
  useEffect(() => () => { if (!talking.current) dropHeld(); }, []);
  useBack(!!hold, dropHeld);
  useEffect(() => { if (hold && !hold.talked) void line.say(spokenPause(hold.pause)); }, [hold]);

  const long = side === "long", free = wallet.account?.free;
  const away = (gap: number) => tidy((price ?? 0) * (1 + (long ? -gap : gap)));
  // Until one is chosen the stop keeps two percent away. It never sits past where the exchange would close it.
  const reach = 0.85 / leverage;
  let stop = mark?.coin === coin ? mark.at : away(Math.min(0.02, reach));
  if (price && Math.abs(stop - price) / price > reach) stop = away(reach);
  const p = price ? plan({ coin, side, usd, leverage, stop }, price, { step: STEP[coin], tick: 0.01, least: 5 }) : undefined;
  const choose = (at: number) => { if (price && (long ? at < price : at > price)) setStop({ coin, at: tidy(at) }); };
  const flip = (next: "long" | "short") => { if (next !== side) { setSide(next); if (mark && price) setStop({ coin, at: tidy(2 * price - stop) }); } };
  const send = (o: Order, said: string, against = false) => enter(o, said, against).then((done) => {
    if (!done) return;
    setWords("");
    app.toast(t(`${o.coin} ${sideName(o.side)} · ${shortPrice(done.price)}에 들어갔어요`, `${o.coin} ${o.side} opened at ${shortPrice(done.price)}`));
  }, (e) => { dropHeld(); app.toast(trouble(e)); void refresh(); });
  const [looking, setLooking] = useState(false);
  const go = async () => {
    const order = { coin, side, usd, leverage, stop };
    unlock();
    setLooking(true);
    const stopped = await check(order, words).finally(() => setLooking(false));
    if (!stopped) void send(order, words);
  };
  const out = () => leave(coin).then(() => app.toast(t("정리했어요", "Closed")), (e) => { app.toast(trouble(e)); void refresh(); });

  const lines: Line[] = held
    ? [{ kind: "entry", price: held.entry, label: t("진입", "Entry") }, ...(held.stop ? [{ kind: "stop" as const, price: held.stop, label: t("손절", "Stop") }] : [])]
    : price && wallet.funded && !rest ? [{ kind: "stop", price: stop, label: t("틀리면", "Wrong at") }] : [];
  const problem = p?.problem === "small" ? t("금액이 너무 작아요", "The amount is too small")
    : p?.problem ? t("틀릴 가격을 다시 정해 주세요", "Set the wrong price again")
    : free !== undefined && usd > free * 0.99 ? t(`쓸 수 있는 돈은 ${dollars(Math.floor(free * 0.99))}`, `You have ${dollars(Math.floor(free * 0.99))} free`) : "";
  return <div className="page trade">
    <Segmented<Coin> label={t("코인", "Coin")} value={coin} onChange={setCoin} options={COINS.map((c) => [c, c])}/>
    <Chart symbol={coin + "USDT"} interval="15m" source="aster" plain lines={lines} zone={!held && !rest && wallet.funded && price ? [price, stop] : undefined} onPick={held || rest || !wallet.funded ? undefined : choose}/>
    {!wallet.funded ? <button className="btn is-yellow wide" onClick={() => void money.get()} disabled={money.busy}>{money.label}</button>
    : held ? <div className="trade-held">
      <span>{coin} {sideName(held.side)} {held.leverage}x</span>
      <strong className={tone(held.pnl)}>{signed(held.pnl)}</strong>
      {!held.stop && <p className="down" role="alert">{t("손절이 걸려 있지 않아요", "There is no stop on this")}</p>}
      <button className="btn is-yellow wide" onClick={out} disabled={!!wallet.busy}>{wallet.busy === "close" ? t("정리하는 중", "Closing") : t("정리하기", "Close it")}</button>
    </div> : rest ? <div className="trade-held">
      <span>{t("쉬는 중", "Taking a break")}</span>
      <strong role="timer">{mmss(rest.left)}</strong>
      {onTalk && <button className="btn is-yellow wide" onClick={onTalk}>{t("반스랑 얘기하기", "Talk to Banns")}</button>}
      <button className="btn is-ghost wide" onClick={wake}>{t("그만 쉬기", "End the break")}</button>
    </div> : <div className="trade-form">
      <Segmented<"long" | "short"> label={t("방향", "Direction")} value={side} onChange={flip} options={[["long", sideName("long")], ["short", sideName("short")]]}/>
      <label className="amount"><span>$</span><input inputMode="numeric" aria-label={t("넣을 금액", "Amount")} value={usd ? usd.toLocaleString("en-US") : ""} placeholder="0"
        style={{ width: Math.max(1, usd.toLocaleString("en-US").length) + 0.1 + "ch" }} onChange={(e) => setUsd(Math.min(999_999, Number(e.target.value.replace(/\D/g, ""))))}/></label>
      <div className="lever" style={{ "--p": (leverage - 1) / (MAX_LEVERAGE - 1) } as CSSProperties}>
        <input type="range" min={1} max={MAX_LEVERAGE} value={leverage} aria-label={t("배율", "Leverage")} aria-valuetext={leverage + "x"} onChange={(e) => setLeverage(Number(e.target.value))}/>
        <output aria-hidden="true">{leverage}x</output>
      </div>
      <p role="status" className={"risk" + (problem ? "" : " down")}>{problem || (p ? t(`틀리면 −${dollars(p.loss)}`, `If wrong −${dollars(p.loss)}`) : "")}</p>
      <input className="why" value={words} maxLength={120} onChange={(e) => setWords(e.target.value)} placeholder={t("왜 지금이에요?", "Why now?")} aria-label={t("들어가는 이유", "Why I am going in")}/>
      <button className="btn is-yellow wide" onClick={go} disabled={!!wallet.busy || looking || !p || !!problem || free === undefined}>{wallet.busy === "open" || looking ? t("넣는 중", "Sending") : t(`${sideName(side)} 넣기`, `Go ${side}`)}</button>
    </div>}
    {hold && createPortal(<Hold key={hold.talked ? "talked" : "first"} talked={hold.talked} speaking={line.speaking} busy={!!wallet.busy}
      title={hold.talked ? t("얘기해 보니 어때요?", "How does it look now?") : t("잠깐만요.\n", "Hold on.\n") + hold.pause.title[getLang()]}
      line={hold.talked ? undefined : hold.pause.line?.[getLang()]}
      onRest={() => { line.stop(); letGo(); }} onTalk={onTalk && (() => { talking.current = true; line.stop(); onTalk(); })}
      onGo={() => { line.stop(); void send(hold.order, hold.words, true); }}/>, document.body)}
  </div>;
}

/** Banns in front of an order: why, and three ways on. The choice is always the user's. */
function Hold({ title, line, talked, speaking, busy, onRest, onTalk, onGo }: {
  title: string; line?: string; talked?: boolean; speaking: boolean; busy: boolean; onRest: () => void; onTalk?: () => void; onGo: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  // The order button was right here a moment ago: a second tap of the same finger must not go through.
  useEffect(() => { const id = window.setTimeout(() => setOpen(true), 1400); box.current?.focus(); return () => window.clearTimeout(id); }, []);
  return <div className={"hold" + (talked ? " is-talked" : "") + (speaking ? " is-speaking" : "")} role="alertdialog" aria-label={title} tabIndex={-1} ref={box}>
    <svg className="hold-face" viewBox="0 0 390 250" aria-hidden="true">
      <path className="hold-brow" d="M84 18q26 -24 64 -14M242 4q38 -10 64 14"/>
      <ellipse cx="118" cy="86" rx="31" ry="42"/><ellipse cx="272" cy="86" rx="31" ry="42"/>
      <circle className="hold-light" cx="130" cy="69" r="11"/><circle className="hold-light" cx="284" cy="69" r="11"/>
      <ellipse className="hold-cheek" cx="62" cy="166" rx="36" ry="21"/><ellipse className="hold-cheek" cx="328" cy="166" rx="36" ry="21"/>
      <path className="hold-mouth" d={talked ? "M158 176q37 34 74 0" : "M168 190q27 -10 54 0"}/>
    </svg>
    <div className="hold-words"><h1>{title}</h1>{line && <p>{line}</p>}</div>
    <div className="hold-keys">
      <button className="hold-rest" onClick={onRest} disabled={busy}>{t("10분 쉴게", "Rest 10 min")}</button>
      {onTalk && <button className="hold-talk" aria-label={t("반스랑 얘기하기", "Talk it over")} onClick={onTalk} disabled={busy}><IconMic size={26}/></button>}
      <button className="hold-go" onClick={onGo} disabled={busy || !open}>{busy ? t("넣는 중", "Sending") : t("그래도 넣기", "Send it anyway")}</button>
    </div>
  </div>;
}

/** An order decoded from the user's own sentence: drawn on the chart, read, and sent by them. */
export function OrderCard({ order, words, onSend }: { order: Order; words: string; /** On the voice screen: sent the way a spoken "send it" is. */ onSend?: () => void }) {
  const app = useApp(), wallet = useWallet(), price = useMark(order.coin);
  const [sent, setSent] = useState<number>();
  const [busy, setBusy] = useState(false);
  useAccount(15_000);
  const held = wallet.account?.holdings.find((h) => h.coin === order.coin);
  const p = price ? plan(order, price, { step: STEP[order.coin], tick: 0.01, least: 5 }) : undefined;
  const free = wallet.account?.free;
  const problem = p?.problem === "small" ? t("금액이 너무 작아요", "The amount is too small")
    : p?.problem ? t("틀릴 가격을 다시 정해 주세요", "Set the wrong price again")
    : free !== undefined && order.usd > free * 0.99 ? t(`쓸 수 있는 돈은 ${dollars(Math.floor(free * 0.99))}`, `You have ${dollars(Math.floor(free * 0.99))} free`) : "";
  const change = () => { setDraft({ order, words }); app.go("trade"); };
  const go = async () => {
    unlock();
    setBusy(true);
    try {
      // A rushed order is taken to the trade page, where Banns steps in front of it.
      if (await check(order, words)) return app.go("trade");
      const done = await enter(order, words);
      if (done) setSent(done.price);
    } catch (e) { app.toast(trouble(e)); void refresh(); } finally { setBusy(false); }
  };
  const lines: Line[] = held ? [{ kind: "entry", price: held.entry, label: t("진입", "Entry") }, ...(held.stop ? [{ kind: "stop" as const, price: held.stop, label: t("손절", "Stop") }] : [])]
    : [...(price ? [{ kind: "entry" as const, price, label: t("진입", "Entry") }] : []), { kind: "stop", price: order.stop, label: t("틀리면", "Wrong at") }];
  return <div className="order">
    <Chart symbol={order.coin + "USDT"} interval="15m" source="aster" plain lines={lines} zone={!held && price ? [price, order.stop] : undefined}/>
    <div className="order-card">
      <button onClick={onSend ? undefined : held ? () => app.go("trade") : change} disabled={!!onSend} aria-label={t("주문 고치기", "Change the order")}>
        <span><b>{order.coin} {sideName(order.side)} {order.leverage}x</b><i>{dollars(order.usd)}</i></span>
        {held ? <span><b className={tone(held.pnl)}>{signed(held.pnl)}</b><i>{shortPrice(held.entry)}</i></span>
          : <span><b className="down">{problem || (p ? t(`틀리면 −${dollars(p.loss)}`, `If wrong −${dollars(p.loss)}`) : "")}</b><i>{shortPrice(order.stop)}</i></span>}
      </button>
      {!held && sent === undefined && <button className="btn is-yellow" onClick={onSend ?? go} disabled={busy || !!wallet.busy || !p || !!problem || free === undefined}>{busy ? t("넣는 중", "Sending") : t("넣기", "Send")}</button>}
    </div>
  </div>;
}

/** The candles around one finished trade, with where it went in and where it came out. */
function TradeChart({ x }: { x: ClosedTrade }) {
  const age = Date.now() - x.openedAt, hour = 3600_000;
  const interval: Interval = age < 12 * hour ? "15m" : age < 50 * hour ? "1h" : age < 200 * hour ? "4h" : "1d";
  const long = x.side === "long";
  const marks: Mark[] = [{ at: x.openedAt, price: x.entry, up: long, label: sideName(x.side) }, { at: x.closedAt, price: x.exit, up: !long, label: signed(x.pnl) }];
  return <Chart symbol={x.symbol} interval={interval} source="aster" plain marks={marks}/>;
}

/** Finished trades beside what was said going in. Orders that were let go stand among them. */
export function TradeList() {
  const app = useApp(), wallet = useWallet();
  const [failed, setFailed] = useState(false);
  const read = () => { setFailed(false); readTrades().catch(() => setFailed(true)); };
  useEffect(read, []);
  const all = wallet.trades, since = Date.now() - 7 * 86_400_000;
  const net = (all ?? []).filter((x) => x.closedAt >= since).reduce((n, x) => n + x.pnl, 0);
  const seen = all ? habits(all).habits[0]?.text : undefined;
  const [open, setOpen] = useState<string>();
  const rows = [...(all ?? []).slice(0, 60).map((x) => ({ at: x.closedAt, x })), ...wallet.rests.map((r) => ({ at: r.at, r }))].sort((a, b) => b.at - a.at);
  if (failed) return <div className="records-none"><button className="btn is-yellow" onClick={read}>{t("다시 읽기", "Try again")}</button></div>;
  if (!all || !rows.length) return <div className="records-none">
    {all && <button className="btn is-yellow" onClick={() => app.go("trade")}>{t("매매하기", "Trade")}</button>}
  </div>;
  return <>
    <div className="trade-sum"><strong className={tone(net)}>{signed(net)}</strong><span>{t("최근 7일", "Last 7 days")}</span></div>
    {rows.map((row) => {
      if ("r" in row) return <div key={"r" + row.at} className="trade-row">
        <div><b>{row.r.coin} {sideName(row.r.side)}</b>{row.r.words && <span>“{row.r.words}”</span>}</div><em className="gold">{t("쉼", "Let go")}</em>
      </div>;
      const x = row.x, coin = x.symbol.replace("USDT", ""), said = wordFor(wallet.words, coin, x.openedAt);
      const id = x.symbol + x.openedAt;
      return <div key={id}>
        <button className="trade-row" aria-expanded={open === id} onClick={() => setOpen(open === id ? undefined : id)}>
          <div><b>{coin} {sideName(x.side)}{said ? ` ${said.leverage}x` : ""}</b>
            {(said?.text || said?.against) && <span>{said.text && `“${said.text}” `}{said.against && t("그래도 넣음", "sent anyway")}</span>}</div>
          <em className={tone(x.pnl)}>{signed(x.pnl)}</em>
        </button>
        {open === id && <TradeChart x={x}/>}
      </div>;
    })}
    {seen && <div className="trade-say"><Character plain size={64} color="#fcd535"/><p>{t(seen.ko, seen.en)}</p></div>}
  </>;
}
