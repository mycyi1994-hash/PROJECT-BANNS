import { useEffect, useRef, useState } from "react";
import { Character } from "./Character";
import { t } from "./i18n";
import { IconMic, IconMicOff, IconRefresh, IconStop, IconX } from "./icons";
import { openCall, type LiveCall } from "./liveCall";
import type { ListenFault, Speech } from "./speech";
import { useLeave } from "./ui";
import { Chart } from "./Chart";
import { chartAsk, type ChartView } from "@banns/agent/market";
import { step, told, type Act, type Following } from "@banns/agent/act";
import type { Order } from "@banns/agent/aster";
import type { ReactNode } from "react";
import { getLang } from "./i18n";
import { OrderCard } from "./Wallet";
import { canAct, ground, perform } from "./wallet-aster";

export type Laid = { order: Order; words: string };

type Phase = "opening" | "listening" | "thinking" | "speaking" | "muted" | "error";

/** One voice screen for both ways of talking: the face, the words being said, and two buttons.
    The face and the microphone button show whose turn it is; the status is written out only when they cannot. */
function Stage(p: {
  phase: Phase; status: string; mine: string; banns: string; note?: string; muted: boolean;
  /** An order laid out from what was said: it takes the chart's place. */
  card?: ReactNode;
  onMute: () => void; onRetry?: () => void; onInterrupt?: () => void; onEnd: () => void;
  /** How loud the call is right now, 0 to 1. Without it the face moves at its own pace. */
  level?: () => number;
  chart?: ChartView;
}) {
  const box = useRef<HTMLDivElement>(null);
  useLeave(box, 240);
  const level = useRef(p.level);
  level.current = p.level;
  const live = !!p.level;
  useEffect(() => {
    if (!live || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    let id = 0, now = 0;
    const draw = () => {
      // Rises at once, falls slowly: follows the voice without shaking.
      const next = Math.min(1, Math.max(0, level.current?.() || 0));
      now += (next - now) * (next > now ? 0.4 : 0.1);
      box.current?.style.setProperty("--level", now.toFixed(3));
      id = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(id);
  }, [live]);
  useEffect(() => { box.current?.focus(); }, []);
  useEffect(() => {
    const el = box.current?.querySelector(".stage-words");
    el?.scrollTo({ top: el.scrollHeight });
  }, [p.banns]);
  const plain = !["listening", "thinking", "speaking"].includes(p.phase) || !(p.mine || p.banns);
  return <div className={"voice-stage is-" + p.phase + (live ? " is-live" : "") + (p.chart || p.card ? " has-chart" : "")} role="region" aria-label={t("음성 대화", "Voice chat")} tabIndex={-1} ref={box}>
    <p className={"stage-status" + (plain ? "" : " is-quiet")} role="status">{p.status}</p>
    <div className="stage-figure" aria-hidden="true">
      <Character plain color="#fcd535" size={190} talking={p.phase === "speaking"}/>
      <span className="stage-dots"><i/><i/><i/></span>
    </div>
    {p.card ?? (p.chart && <Chart key={p.chart.symbol + p.chart.interval} {...p.chart}/>)}
    <div className="stage-words">
      {p.mine && <p className="stage-mine">{p.mine}</p>}
      {p.banns && <p className="stage-banns" aria-live="polite">{p.banns}</p>}
      {p.note && <p className="stage-note" role="alert">{p.note}</p>}
    </div>
    <div className="stage-controls">
      {p.onRetry ? <button aria-label={t("다시 시도", "Retry")} onClick={p.onRetry}><IconRefresh/></button>
        : p.onInterrupt ? <button aria-label={t("말 끊기", "Interrupt")} onClick={p.onInterrupt}><IconStop size={22}/></button>
        : <button className="stage-mic" aria-label={p.muted ? t("마이크 켜기", "Unmute") : t("마이크 끄기", "Mute")} onClick={p.onMute}>{p.muted ? <IconMicOff/> : <IconMic/>}</button>}
      <button className="stage-end" aria-label={t("끝내기", "End")} onClick={p.onEnd}><IconX/></button>
    </div>
  </div>;
}

/** Live call through the server. `fallback` hands over to the browser's own voice when it cannot be opened. */
export function LiveStage({ thread, done, fallback }: { thread: string; done: (failed?: boolean) => void; fallback: () => void }) {
  const [phase, setPhase] = useState<Phase>("opening");
  const [muted, setMuted] = useState(false);
  const [mine, setMine] = useState("");
  const [banns, setBanns] = useState("");
  const [denied, setDenied] = useState(false);
  const [round, setRound] = useState(0);
  const [chart, setChart] = useState<ChartView>();
  const active = useRef<LiveCall | undefined>(undefined);
  const cancel = useRef<AbortController | undefined>(undefined);
  // What a sentence does is decided here by the same fixed rules the server runs, and done at once.
  const following = useRef<Following>({});
  const [card, setCard] = useState<Laid>();
  const act = (a: Act) => {
    if (a.do === "lay") return setCard({ order: a.order as Order, words: a.words });
    if (a.do === "ask") return;
    if (a.do !== "send") setCard(undefined);
    void perform(a).then((o) => { if (a.do !== "drop") active.current?.did(o); });
  };
  /** A tap on the card: done here, shown in words. Banns hears of it with the wallet. */
  const tap = (c: Laid) => void perform({ do: "send", ...c, anyway: false }).then((o) => { setBanns(told(o, getLang())); active.current?.moved(); });
  useEffect(() => {
    const c = new AbortController();
    cancel.current = c;
    setPhase("opening");
    setDenied(false);
    openCall(thread, {
      onReady: () => setPhase((x) => (x === "opening" ? "listening" : x)),
      onMode: (m) => setPhase((x) => (m === "speaking" ? "speaking" : x === "thinking" ? x : "listening")),
      onSaid: (who, text) => {
        if (who === "me") {
          setMine(text); setBanns(""); setChart((c) => chartAsk(text) ?? c); setPhase("thinking");
          if (!canAct()) return;
          const s = step(following.current, text, ground());
          following.current = s.now;
          if (s.act) act(s.act);
        }
        else setBanns(text);
      },
      onEnd: (failed) => { if (!c.signal.aborted) done(failed); },
    }, c.signal).then((x) => {
      if (c.signal.aborted) return void x.end();
      active.current = x;
    }, (e) => {
      if (c.signal.aborted) return;
      if (["NotAllowedError", "NotFoundError", "NotReadableError"].includes((e as Error)?.name)) { setDenied(true); setPhase("error"); }
      else fallback();
    });
    return () => { c.abort(); void active.current?.end(); active.current = undefined; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thread, round]);
  const leave = async () => {
    cancel.current?.abort();
    const x = active.current;
    active.current = undefined;
    await x?.end();
    done();
  };
  const shown: Phase = muted && phase === "listening" ? "muted" : phase;
  return <Stage phase={shown} chart={chart} mine={mine} banns={banns} muted={muted}
    card={card && <OrderCard key={card.words + card.order.stop} {...card} onSend={() => tap(card)}/>}
    status={denied ? t("마이크를 쓸 수 없어요", "No microphone") : phase === "opening" ? t("반스를 부르는 중", "Calling Banns")
      : shown === "muted" ? t("마이크 꺼짐", "Muted") : phase === "speaking" ? t("말하는 중", "Speaking")
      : phase === "thinking" ? t("생각하는 중", "Thinking") : t("듣고 있어요", "Listening")}
    note={denied ? t("브라우저에서 마이크를 허용해 주세요.", "Allow the microphone in your browser.") : undefined}
    onMute={() => { active.current?.mute(!muted); setMuted(!muted); }}
    onRetry={denied ? () => setRound((n) => n + 1) : undefined}
    level={() => active.current?.level(phase === "speaking") ?? 0} onEnd={() => void leave()}/>;
}

/** Voice through the browser (or the local speech server): one turn at a time, sentence by sentence. */
export function TurnStage({ speech, busy, mine, banns, card, onSay, onExit }: {
  speech: Speech; busy: boolean; mine: string; banns: string; card?: Laid; onSay: (text: string) => void; onExit: () => void;
}) {
  const [muted, setMuted] = useState(false);
  const [heard, setHeard] = useState("");
  const [micError, setMicError] = useState<ListenFault>();
  const [round, setRound] = useState(0);
  /** Listening that ends at once, again and again, is a browser that cannot listen: it is said, not looped. */
  const quick = useRef(0);
  useEffect(() => {
    const hide = () => { if (document.hidden) setMuted(true); };
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, []);
  const speaking = speech.playing;
  const listening = !muted && !busy && !speaking && !micError;
  // Never fabricate a sentence when microphone access fails.
  useEffect(() => {
    if (!listening) return;
    let cancelled = false, committed = false;
    const fail = (why: ListenFault) => { if (!cancelled) setMicError(why); };
    const began = performance.now();
    let again = 0;
    const stop = speech.listen((said, final) => {
      if (cancelled || committed) return;
      quick.current = 0;
      setHeard(said);
      if (final && said.trim()) { committed = true; setHeard(""); onSay(said); }
    }, () => {
      if (cancelled || committed) return;
      // Silence ended the session: listen again.
      setHeard("");
      quick.current = performance.now() - began < 700 ? quick.current + 1 : 0;
      if (quick.current >= 4) return fail("failed");
      again = window.setTimeout(() => setRound((n) => n + 1), quick.current ? 400 : 0);
    }, fail);
    return () => { cancelled = true; window.clearTimeout(again); stop?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listening, round]);
  const phase: Phase = micError ? "error" : speaking && !speech.preparing ? "speaking"
    : busy || speech.preparing || speech.processing ? "thinking" : muted ? "muted" : "listening";
  const [chart, setChart] = useState<ChartView>();
  useEffect(() => { const c = chartAsk(mine); if (c) setChart(c); }, [mine]);
  return <Stage phase={phase} chart={chart} mine={heard || mine} banns={heard ? "" : banns} muted={muted}
    card={card && <OrderCard key={card.words + card.order.stop} {...card} onSend={() => onSay(t("넣어", "send it"))}/>}
    status={micError === "unsupported" ? t("이 브라우저는 음성을 못 들어요", "This browser cannot listen")
      : micError === "failed" ? t("음성 인식이 끊겼어요", "Listening stopped")
      : micError ? t("마이크를 쓸 수 없어요", "No microphone") : phase === "speaking" ? t("말하는 중", "Speaking")
      : speech.preparing ? t("목소리를 준비하는 중", "Preparing audio") : speech.processing ? t("말씀을 옮겨 적는 중", "Transcribing")
      : phase === "thinking" ? t("생각하는 중", "Thinking") : muted ? t("마이크 꺼짐", "Muted") : t("듣고 있어요", "Listening")}
    note={micError === "unsupported" ? t("Chrome이나 Safari에서 열어 주세요.", "Open it in Chrome or Safari.")
      : micError === "blocked" ? t("브라우저에서 마이크를 허용해 주세요.", "Allow the microphone in your browser.")
      : speech.speakerError ? t("소리가 나지 않아요.", "No sound.") : undefined}
    onMute={() => setMuted(!muted)}
    onInterrupt={speaking ? speech.stop : undefined}
    onRetry={micError ? () => { quick.current = 0; setMicError(undefined); setMuted(false); } : undefined}
    onEnd={onExit}/>;
}
