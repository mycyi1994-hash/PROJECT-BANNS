import { useEffect, useRef, useState } from "react";
import type { Coin } from "@banns/agent/aster";
import { useApp } from "./app-context";
import { IconCompose, IconGhost, IconMenu, IconWave } from "./icons";
import { Scene, useFeed, usePrice } from "./Scene";
import { cents, dollars, shortPrice, signed, trouble } from "./money";
import { fund, refresh, useWallet } from "./wallet-aster";
import { useRest } from "./Wallet";
import { multiUser } from "./night/client";
import { mmss, t } from "./i18n";

export const TALK_FIRST = () =>
  t("지금 고민 중인 매매를 같이 짚어 줘.", "Help me think through a trade.");

/** Counts to a new amount instead of jumping there. */
function useCount(to: number) {
  const [n, set] = useState(to);
  const from = useRef(to);
  useEffect(() => {
    const start = from.current, gap = to - start, began = performance.now();
    if (Math.abs(gap) < 20 || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { from.current = to; return set(to); }
    let frame = requestAnimationFrame(function step(now) {
      const p = Math.min(1, (now - began) / 900);
      from.current = start + gap * (1 - (1 - p) ** 4);
      set(from.current);
      if (p < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [to]);
  return n;
}

/** The first screen is the wallet: what I have, what I am in, and Banns sitting on the price. */
export function Home({ due, hello, review, isPrivate, startVoice, signedIn, live, ready, connect, write, writing, behind, menu }: {
  due: number; hello: { text: string; due: boolean }; review: () => void; isPrivate: boolean;
  startVoice: () => void; signedIn: boolean; live?: boolean; ready: boolean | null; connect: () => void;
  write: () => void; writing: boolean; menu: () => void;
  /** A call is open in front of it. */
  behind: boolean;
}) {
  if (isPrivate) return <div className="scroll"><div className="home"><div className="private-hero">
    <IconGhost size={30} /><h1>{t("비공개 채팅", "Private chat")}</h1>
    <p>{t("이 대화는 남지 않아요.", "This chat is not saved.")}</p>
  </div></div></div>;
  const join = multiUser && !signedIn;
  const able = !signedIn || ready === true;
  const talk = join ? connect : startVoice;
  return <Wallet {...{ due, hello, review, write, writing, behind, menu, talk, able, join, live }}
    status={signedIn && !ready ? ready === null ? t("연결 확인 중", "Connecting") : t("지금은 AI에 연결할 수 없어요", "AI is unavailable right now") : ""}/>;
}

function Wallet({ due, hello, review, write, writing, behind, menu, talk, able, join, live, status }: {
  due: number; hello: { text: string; due: boolean }; review: () => void; write: () => void; writing: boolean; behind: boolean; menu: () => void;
  talk: () => void; able: boolean; join: boolean; live?: boolean; status: string;
}) {
  const app = useApp(), wallet = useWallet();
  const holding = wallet.account?.holdings[0], rest = useRest();
  const coin: Coin = holding?.coin ?? "BTC";
  const feed = useFeed(coin), price = usePrice(feed);
  const pull = useRef<number | undefined>(undefined);
  useEffect(() => {
    void refresh();
    const again = window.setInterval(() => !document.hidden && void refresh(), 10_000);
    const seen = () => !document.hidden && void refresh();
    document.addEventListener("visibilitychange", seen);
    return () => { window.clearInterval(again); document.removeEventListener("visibilitychange", seen); };
  }, []);
  // Between two readings of the account, the price itself moves the money.
  const moved = holding && price ? (price - holding.mark) * holding.size * (holding.side === "long" ? 1 : -1) : 0;
  const equity = useCount((wallet.account?.equity ?? 0) + moved), today = (wallet.account?.today ?? 0) + moved;
  const known = !!wallet.account || !wallet.funded;
  const start = () => fund().then((n) => n && app.toast(t(`연습 달러 ${dollars(n)}가 들어왔어요`, `${dollars(n)} of play money arrived`)), (e) => app.toast(trouble(e)));
  return <div className={"partner-home" + (rest ? " is-resting" : "")} inert={behind} onTouchStart={(e) => { pull.current = e.touches[0].clientY; }}
    onTouchEnd={(e) => { if (able && !join && pull.current !== undefined && pull.current - e.changedTouches[0].clientY > 70) write(); }}>
    <Scene feed={feed} onTouch={able ? talk : undefined} lines={holding ? [{ kind: "entry", price: holding.entry, label: t("진입", "Entry") }] : []}>
      <header className="scene-head">
        <h1>Banns Wallet <em>{t("연습", "Practice")}</em></h1>
        <button onClick={() => app.go("trades")} disabled={!wallet.funded} aria-label={t("내 매매", "My trades")}>
          <strong>{known ? dollars(equity) : "$"}</strong>
          {wallet.account && <span className={today < -0.005 ? "down" : today > 0.005 ? "up" : ""}>{signed(today)} {t("오늘", "today")}</span>}
          {wallet.stale && <span role="status">{t("잔고를 다시 읽는 중", "Reading the balance again")}</span>}
        </button>
      </header>
      <div className="scene-tools">
        {!join && <button className="round-btn" aria-label={t("글로 쓰기", "Write")} onClick={write} disabled={!able}><IconCompose size={21}/></button>}
        <button className="round-btn" aria-label={t("메뉴", "Menu")} onClick={menu}><IconMenu/></button>
      </div>
      <div className={"scene-foot" + (writing ? " is-writing" : "")}>
        {hello.due && !writing && <p>{hello.text}</p>}
        {due > 0 && !writing && <button className="review-due" onClick={review}>{t(`다시 볼 판단 ${due}건`, `${due} decisions to revisit`)}</button>}
        {!writing && <>
          {holding ? <button className="scene-pill" onClick={() => app.go("trade")}>
            <b>{holding.coin} {holding.side === "long" ? t("롱", "long") : t("숏", "short")}</b><span>{holding.leverage}x</span>
            <em className={holding.pnl + moved < 0 ? "down" : "up"}>{signed(holding.pnl + moved)}</em>
          </button> : rest ? <button className="scene-pill" onClick={() => app.go("trade")}><b>{t("쉬는 중", "On a break")}</b><em>{mmss(rest.left)}</em></button> : !wallet.funded && <button className="scene-pill is-start" onClick={start} disabled={!!wallet.busy}>
            {wallet.busy === "wallet" ? t("지갑 만드는 중", "Making your wallet") : wallet.busy ? t("연습 달러 받는 중", "Getting play money") : t("연습 달러 $1,000 받기", "Get $1,000 of play money")}
          </button>}
          <div className="scene-keys">
            <button onClick={() => app.go("deposit")}>{t("입금", "Deposit")}</button>
            <button className="talk-live" aria-label={t("말하기", "Talk")} onClick={talk} disabled={!able}><IconWave size={34}/></button>
            <button onClick={() => app.go(wallet.funded ? "trade" : "deposit")}>{t("매매", "Trade")}</button>
          </div>
        </>}
        <small role="status">{status || (price ? `${coin} ${shortPrice(price)}` : "") + (live && !join ? t(" · 통화 음성 ElevenLabs", " · Call audio by ElevenLabs") : "")}</small>
      </div>
    </Scene>
  </div>;
}
