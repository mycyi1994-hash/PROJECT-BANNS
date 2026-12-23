import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { COINS, MAX_LEVERAGE, plan, type Coin, type Order } from "@banns/agent/aster";
import { habits, MIN_TRADES } from "@banns/agent/habits";
import { useApp } from "./app-context";
import { Character } from "./Character";
import { IconChevronLeft } from "./icons";
import { Scene, useFeed, usePrice } from "./Scene";
import { cents, dollars, shortPrice, signed, trouble } from "./money";
import { check, dropHeld, enter, fund, leave, letGo, readTrades, refresh, spokenPause, useWallet, wake, wordFor, type Rest } from "./wallet-aster";
import { unlock, useLine } from "./bannsVoice";
import type { Speech } from "./speech";
import { HoldStage } from "./VoiceStage";
import { openFrom } from "./Scene";
import { useBack } from "./back";
import { getLang, mmss, t } from "./i18n";

const sideName = (side: "long" | "short") => side === "long" ? t("롱", "Long") : t("숏", "Short");

function Sheet({ title, className, children }: { title: ReactNode; className: string; children: ReactNode }) {
  const app = useApp();
  return <section className={"wallet " + className}>
    <header><button className="round-btn" aria-label={t("뒤로", "Back")} onClick={app.back}><IconChevronLeft/></button>{title}</header>
    {children}
  </section>;
}

/** Banns on the price of whatever is held, beside a conversation on a wide screen. */
export function Desk({ onTouch }: { onTouch: () => void }) {
  const { account } = useWallet(), h = account?.holdings[0], feed = useFeed(h?.coin ?? "BTC");
  return <Scene feed={feed} onTouch={onTouch} lines={h ? [{ kind: "entry", price: h.entry, label: t("진입", "Entry") }] : []}/>;
}

export function Deposit() {
  const app = useApp(), wallet = useWallet();
  const [got, setGot] = useState<number>();
  const claim = () => fund().then((n) => n && setGot(n), (e) => app.toast(trouble(e)));
  const copy = () => navigator.clipboard.writeText(wallet.address!).then(() => app.toast(t("주소를 복사했어요", "Address copied")), () => undefined);
  return <Sheet className="deposit" title={<h1>{t("입금", "Deposit")}</h1>}>
    <div className={"note" + (wallet.busy ? " is-busy" : got ? " is-in" : "")}>
      <span>{t("연습 달러", "Play money")}</span><strong>{dollars(got ?? 1000)}</strong><Character plain size={88} color="#fcd535"/>
      <small>Aster testnet</small>
    </div>
    <h2>{got ? t("들어왔어요", "It’s in") : t("받으면 바로 매매할 수 있어요", "Get it and you can trade right away")}</h2>
    <p>{t("진짜 돈이 아니에요. 주문은 Aster 테스트 거래소에서 체결돼요.", "Not real money. Orders are filled on Aster’s test exchange.")}</p>
    <div className="wallet-foot">
      {wallet.address && <button className="address" onClick={copy}>{t("내 지갑", "My wallet")} {wallet.address.slice(0, 6)}…{wallet.address.slice(-4)}</button>}
      {got ? <button className="btn is-yellow" onClick={() => app.go("trade")}>{t("매매하기", "Trade")}</button>
        : <button className="btn is-yellow" onClick={claim} disabled={!!wallet.busy}>
          {wallet.busy === "wallet" ? t("지갑 만드는 중", "Making your wallet") : wallet.busy ? t("받는 중", "Getting it") : t("$1,000 받기", "Get $1,000")}</button>}
      <small>{t("이 주소로 진짜 코인을 보내지 마세요.", "Do not send real coins to this address.")}</small>
    </div>
  </Sheet>;
}

/** Two decimals on a cheap coin, whole dollars on a dear one. */
const tidy = (n: number) => { const step = n >= 10_000 ? 10 : n >= 1000 ? 1 : n >= 100 ? 0.1 : 0.01; return Number((Math.round(n / step) * step).toFixed(2)); };

/** The break that is running, and how long it still has. */
export function useRest(): { rest: Rest; left: number } | undefined {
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

export function Trade({ speech, ownVoice, onTalk }: { speech: Speech; ownVoice: boolean; onTalk?: () => void }) {
  const rest = useRest(), line = useLine(speech, ownVoice);
  const app = useApp(), wallet = useWallet();
  const [coin, setCoin] = useState<Coin>(wallet.account?.holdings[0]?.coin ?? "BTC");
  const feed = useFeed(coin), price = usePrice(feed);
  const held = wallet.account?.holdings.find((h) => h.coin === coin);
  const [side, setSide] = useState<"long" | "short">("long");
  const [usd, setUsd] = useState(200), [leverage, setLeverage] = useState(3), [words, setWords] = useState("");
  const [mark, setStop] = useState<{ coin: Coin; at: number }>();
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
  useEffect(() => {
    void refresh();
    void readTrades().catch(() => undefined);
    const again = window.setInterval(() => !document.hidden && void refresh(), 8000);
    return () => window.clearInterval(again);
  }, []);
  const long = side === "long", free = wallet.account?.free ?? 0;
  const away = (gap: number, from = price ?? 0) => tidy(from * (1 + (long ? -gap : gap)));
  // Until one is chosen the stop keeps two percent away. It never sits past where the exchange would close it.
  const reach = 0.85 / leverage;
  let stop = mark?.coin === coin ? mark.at : away(Math.min(0.02, reach));
  if (price && Math.abs(stop - price) / price > reach) stop = away(reach);
  const p = price ? plan({ coin, side, usd, leverage, stop }, price, { step: { BTC: 0.001, ETH: 0.001, SOL: 0.01, BNB: 0.01 }[coin], tick: 0.01, least: 5 }) : undefined;
  const choose = (at: number) => { if (price && (long ? at < price : at > price)) setStop({ coin, at: tidy(at) }); };
  const flip = (next: "long" | "short") => { if (next !== side) { setSide(next); if (mark && price) setStop({ coin, at: tidy(2 * price - stop) }); } };
  const nudge = (e: KeyboardEvent) => {
    const by = e.key === "ArrowUp" ? 1 : e.key === "ArrowDown" ? -1 : 0;
    if (by && price) { e.preventDefault(); choose(stop + by * price * 0.001); }
  };
  const send = (o: Order, said: string, against = false) => enter(o, said, against).then((done) => {
    if (!done) return;
    app.toast(t(`${o.coin} ${sideName(o.side)} · ${shortPrice(done.price)}에 들어갔어요`, `${o.coin} ${o.side} opened at ${shortPrice(done.price)}`));
    app.back();
  }, (e) => { dropHeld(); app.toast(trouble(e)); void refresh(); });
  const [looking, setLooking] = useState(false);
  const go = async () => {
    const order = { coin, side, usd, leverage, stop };
    unlock();
    openFrom();
    setLooking(true);
    const stopped = await check(order, words).finally(() => setLooking(false));
    if (!stopped) void send(order, words);
  };
  const out = () => leave(coin).then(() => app.toast(t("정리했어요", "Closed")), (e) => { app.toast(trouble(e)); void refresh(); });

  const moved = held && price ? (price - held.mark) * held.size * (held.side === "long" ? 1 : -1) : 0;
  const pnl = (held?.pnl ?? 0) + moved;
  const lines = held
    ? [{ kind: "entry" as const, price: held.entry, label: t("진입", "Entry") }, ...(held.stop ? [{ kind: "stop" as const, price: held.stop, label: t("손절 ", "Stop ") + shortPrice(held.stop) }] : [])]
    : price ? [{ kind: "stop" as const, price: stop, label: t("틀리면 ", "Wrong at ") + shortPrice(stop) }] : [];
  const problem = !wallet.funded ? "" : p?.problem === "small" ? t("금액이 너무 작아요", "The amount is too small")
    : p?.problem ? t("틀린 가격을 다시 정해 주세요", "Set the wrong price again")
    : usd > free * 0.99 ? t(`쓸 수 있는 돈은 ${dollars(Math.floor(free * 0.99))}`, `You have ${dollars(Math.floor(free * 0.99))} free`) : "";
  return <>
  <Sheet className={"trade" + (rest ? " is-resting" : "")} title={<nav className="coins" aria-label={t("코인", "Coin")}>{COINS.map((c) =>
    <button key={c} aria-pressed={c === coin} onClick={() => setCoin(c)}>{c}{c === coin && price ? <span>{shortPrice(price)}</span> : null}</button>)}</nav>}>
    <div className="trade-scene">
      <Scene feed={feed} lines={rest && !held ? [] : lines} band={[0.2, 0.78]} size={62} onPick={held || rest ? undefined : choose}/>
      {!held && !rest && price && <div className="stop-key" role="slider" tabIndex={0} aria-label={t("틀렸다고 볼 가격", "Price where I am wrong")} aria-valuenow={stop} aria-valuemin={0} aria-valuemax={price * 2} aria-valuetext={shortPrice(stop)} onKeyDown={nudge}/>}
    </div>
    {held ? <div className="trade-form is-held">
      <span className="held-name">{coin} {sideName(held.side)} {held.leverage}x</span>
      <strong className={pnl < 0 ? "down" : "up"}>{signed(pnl)}</strong>
      <p className={held.stop ? "" : "down"}>{!held.stop ? t("손절이 걸려 있지 않아요", "There is no stop on this") : t(`${shortPrice(held.entry)}에 ${cents(held.margin)}로 들어갔어요`, `In at ${shortPrice(held.entry)} with ${cents(held.margin)}`)}</p>
      <button className="btn is-yellow" onClick={out} disabled={!!wallet.busy}>{wallet.busy === "close" ? t("정리하는 중", "Closing") : t("정리하기", "Close it")}</button>
    </div> : rest ? <div className="trade-form is-held">
      <span className="held-name">{t("쉬는 중", "Taking a break")}</span>
      <strong role="timer">{mmss(rest.left)}</strong>
      <p>{t(`${rest.rest.coin} ${sideName(rest.rest.side)}은 안 넣었어요`, `${rest.rest.coin} ${rest.rest.side} was not sent`)}</p>
      {onTalk && <button className="btn is-yellow" onClick={onTalk}>{t("반스랑 얘기하기", "Talk to Banns")}</button>}
      <button className="address" onClick={wake}>{t("그만 쉬기", "End the break")}</button>
    </div> : <div className="trade-form">
      <div className={"sides is-" + side} role="group" aria-label={t("방향", "Direction")}>
        {(["long", "short"] as const).map((s) => <button key={s} aria-pressed={s === side} onClick={() => flip(s)}>{sideName(s)}</button>)}
      </div>
      <label className="amount"><span>$</span><input inputMode="numeric" aria-label={t("넣을 금액", "Amount")} value={usd ? usd.toLocaleString("en-US") : ""} placeholder="0"
        style={{ width: Math.max(1, usd.toLocaleString("en-US").length) + 0.1 + "ch" }} onChange={(e) => setUsd(Math.min(999_999, Number(e.target.value.replace(/\D/g, ""))))}/></label>
      <div className="lever" style={{ "--p": (leverage - 1) / (MAX_LEVERAGE - 1) } as CSSProperties}>
        <input type="range" min={1} max={MAX_LEVERAGE} value={leverage} aria-label={t("배율", "Leverage")} aria-valuetext={leverage + "x"} onChange={(e) => setLeverage(Number(e.target.value))}/>
        <output aria-hidden="true">{leverage}x</output>
      </div>
      <p role="status" className={problem ? "down" : ""}>{problem || (p ? t(`틀리면 잃는 돈 약 ${dollars(p.loss)}`, `If wrong, you lose about ${dollars(p.loss)}`) : t("가격을 읽는 중", "Reading the price"))}</p>
      <input className="why" value={words} maxLength={120} onChange={(e) => setWords(e.target.value)} placeholder={t("왜 지금이에요? 한마디", "Why now? One line")} aria-label={t("들어가는 이유", "Why I am going in")}/>
      {wallet.funded
        ? <button className="btn is-yellow" onClick={go} disabled={!!wallet.busy || looking || !p || !!problem}>{wallet.busy === "open" || looking ? t("넣는 중", "Sending") : t(`${sideName(side)} 넣기`, `Go ${side}`)}</button>
        : <button className="btn is-yellow" onClick={() => app.go("deposit")}>{t("먼저 입금하기", "Deposit first")}</button>}
    </div>}
  </Sheet>
  {hold && <HoldStage key={hold.talked ? "talked" : "first"} talked={hold.talked} speaking={line.speaking} level={line.level} busy={!!wallet.busy}
    title={hold.talked ? t("얘기해 보니 어때요?", "How does it look now?") : t("잠깐만요.\n", "Hold on.\n") + hold.pause.title[getLang()]}
    line={hold.talked ? `${hold.order.coin} ${sideName(hold.order.side)} ${hold.order.leverage}x · ${dollars(hold.order.usd)}` : hold.pause.line?.[getLang()]}
    onRest={() => { line.stop(); letGo(); }} onTalk={onTalk && (() => { talking.current = true; line.stop(); onTalk(); })}
    onGo={() => { line.stop(); void send(hold.order, hold.words, true); }}/>}
  </>;
}

export function Trades() {
  const app = useApp(), wallet = useWallet();
  const [failed, setFailed] = useState(false);
  const read = () => { setFailed(false); readTrades().catch(() => setFailed(true)); };
  useEffect(read, []);
  const all = wallet.trades, since = Date.now() - 7 * 86_400_000;
  const week = all?.filter((x) => x.closedAt >= since) ?? [];
  const net = week.reduce((n, x) => n + x.pnl, 0);
  const seen = all ? habits(all).habits[0]?.text : undefined;
  // Orders that were let go stand among the trades: not going in is a decision too.
  const rows = [...(all ?? []).slice(0, 60).map((x) => ({ at: x.closedAt, x })), ...wallet.rests.map((r) => ({ at: r.at, r }))].sort((a, b) => b.at - a.at);
  const kept = wallet.rests.filter((r) => r.at >= since).length;
  return <Sheet className="trades" title={<h1>{t("내 매매", "My trades")}</h1>}>
    {all && rows.length ? <>
      <strong className="week">{(Math.abs(net) < 100 ? cents : dollars)(net)}</strong>
      <p>{t(`최근 7일 ${week.length}번, 수수료까지`, `${week.length} in the last 7 days, after fees`)}{kept > 0 && t(` · 안 넣고 쉰 것 ${kept}번`, ` · ${kept} let go`)}</p>
      <ul>{rows.map((row) => {
        if ("r" in row) return <li key={"r" + row.at} className="is-rest">
          <div><b>{row.r.coin} {sideName(row.r.side)}</b><span>{row.r.words ? `“${row.r.words}”` : t("안 넣고 쉬었어요", "Took a break instead")}</span></div>
          <em>{t("쉼", "Let go")}</em>
        </li>;
        const x = row.x;
        const coin = x.symbol.replace("USDT", ""), said = wordFor(wallet.words, coin, x.openedAt);
        return <li key={x.symbol + x.openedAt}>
          <div><b>{coin} {sideName(x.side)}{said ? ` ${said.leverage}x` : ""}</b>
            <span>{said?.text ? `“${said.text}”` : `${shortPrice(x.entry)} → ${shortPrice(x.exit)}`}{said?.against && t(" · 그래도 넣음", " · sent anyway")}</span></div>
          <em className={x.pnl < 0 ? "down" : "up"}>{signed(x.pnl)}</em>
        </li>;
      })}</ul>
      {(seen || all.length < MIN_TRADES) && <aside><Character plain size={76} color="#fcd535"/><p>{seen ? t(seen.ko, seen.en) : t(`${MIN_TRADES - all.length}번 더 하면 내 버릇을 짚어 줄게요`, `${MIN_TRADES - all.length} more and I can show you your habits`)}</p></aside>}
    </> : <div className="wallet-empty"><Character plain size={110} color="#fcd535"/>
      <h2>{failed ? t("매매를 읽지 못했어요", "Could not read your trades") : all ? t("아직 끝난 매매가 없어요", "No finished trades yet") : t("읽는 중", "Reading")}</h2>
      {failed ? <button className="btn is-yellow" onClick={read}>{t("다시 읽기", "Try again")}</button>
        : all && <button className="btn is-yellow" onClick={() => app.go(wallet.funded ? "trade" : "deposit")}>{wallet.funded ? t("첫 매매 하기", "Make the first one") : t("입금하기", "Deposit")}</button>}
    </div>}
  </Sheet>;
}
