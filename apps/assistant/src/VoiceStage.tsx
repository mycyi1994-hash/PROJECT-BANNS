import { useEffect, useRef, useState } from "react";
import { t } from "./i18n";
import { IconMic, IconMicOff, IconRefresh, IconStop, IconX } from "./icons";
import { openCall, type LiveCall } from "./liveCall";
import type { Speech } from "./speech";
import { useLeave } from "./ui";
import { Chart } from "./Chart";
import { chartAsk, type ChartView } from "@banns/agent/market";

type Phase = "opening" | "listening" | "thinking" | "speaking" | "muted" | "error";

/** On a call Banns is the screen: only a face, close up. What it does says whose turn it is. */
function Face() {
  return <svg className="stage-face" viewBox="0 0 390 250" aria-hidden="true">
    <g className="face-eyes">
      {[118, 272].map((x) => <g key={x} className="face-eye">
        <ellipse className="face-open" cx={x} cy="86" rx="31" ry="42"/>
        <circle className="face-light" cx={x + 12} cy="69" r="11"/>
        <path className="face-shut" d={`M${x - 30} 88q30 26 60 0`}/>
      </g>)}
    </g>
    <ellipse className="face-cheek" cx="62" cy="166" rx="36" ry="21"/><ellipse className="face-cheek" cx="328" cy="166" rx="36" ry="21"/>
    <path className="face-brow" d="M84 18q26 -24 64 -14"/><path className="face-brow" d="M242 4q38 -10 64 14"/>
    <path className="face-smile" d="M158 176q37 34 74 0"/>
    <path className="face-frown" d="M168 190q27 -10 54 0"/>
    <ellipse className="face-mouth" cx="195" cy="190" rx="27" ry="24"/>
  </svg>;
}

/** One voice screen for both ways of talking: the face, the words being said, and two buttons.
    The face and the microphone button show whose turn it is; the status is written out only when they cannot. */
function Stage(p: {
  phase: Phase; status: string; mine: string; banns: string; note?: string; muted: boolean;
  onMute: () => void; onRetry?: () => void; onInterrupt?: () => void; onEnd: () => void;
  /** How loud the call is right now, 0 to 1. Without it the face moves at its own pace. */
  level?: () => number;
  chart?: ChartView;
}) {
  const box = useRef<HTMLDivElement>(null);
  useLeave(box, 460);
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
  return <div className={"voice-stage is-" + p.phase + (live ? " is-live" : "") + (p.chart ? " has-chart" : "")} role="region" aria-label={t("음성 대화", "Voice chat")} tabIndex={-1} ref={box}>
    <p className={"stage-status" + (plain ? "" : " is-quiet")} role="status">{p.status}</p>
    <div className="stage-figure" aria-hidden="true">
      <Face/>
    </div>
    {p.chart && <div className="stage-chart"><Chart key={p.chart.symbol + p.chart.interval} {...p.chart}/></div>}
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

/** Banns in front of an order: why, and three ways on. The choice is always the user's. */
export function HoldStage({ title, line, talked, speaking, level, busy, onRest, onTalk, onGo }: {
  title: string; line?: string; talked?: boolean; speaking: boolean; level?: () => number; busy: boolean;
  onRest: () => void; onTalk?: () => void; onGo: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  useLeave(box, 460);
  const [open, setOpen] = useState(false);
  // The order button was right here a moment ago: a second tap of the same finger must not go through.
  useEffect(() => { const id = window.setTimeout(() => setOpen(true), 1400); box.current?.focus(); return () => window.clearTimeout(id); }, []);
  const now = useRef(level);
  now.current = level;
  useEffect(() => {
    if (!level) return;
    let id = requestAnimationFrame(function draw() {
      box.current?.style.setProperty("--level", (now.current?.() ?? 0).toFixed(3));
      id = requestAnimationFrame(draw);
    });
    return () => cancelAnimationFrame(id);
  }, [!level]);
  return <div className={"voice-stage is-holding" + (talked ? " is-talked" : "") + (speaking ? " is-speaking" : "") + (level ? " is-live" : "")} role="alertdialog" aria-label={title} tabIndex={-1} ref={box}>
    <div className="stage-figure" aria-hidden="true"><Face/></div>
    <div className="stage-words"><p>{title}</p>{line && <p className="hold-line">{line}</p>}</div>
    <div className="hold-keys">
      <button className="hold-rest" onClick={onRest} disabled={busy}>{t("10분 쉴게", "Rest 10 min")}</button>
      {onTalk && <button className="hold-talk" aria-label={t("반스랑 얘기하기", "Talk it over")} onClick={onTalk} disabled={busy}><IconMic size={26}/></button>}
      <button className="hold-go" onClick={onGo} disabled={busy || !open}>{busy ? t("넣는 중", "Sending") : t("그래도 넣기", "Send it anyway")}</button>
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
  useEffect(() => {
    const c = new AbortController();
    cancel.current = c;
    setPhase("opening");
    setDenied(false);
    openCall(thread, {
      onReady: () => setPhase((x) => (x === "opening" ? "listening" : x)),
      onMode: (m) => setPhase((x) => (m === "speaking" ? "speaking" : x === "thinking" ? x : "listening")),
      onSaid: (who, text) => {
        if (who === "me") { setMine(text); setBanns(""); setChart((c) => chartAsk(text) ?? c); setPhase("thinking"); }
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
    status={denied ? t("마이크를 쓸 수 없어요", "No microphone") : phase === "opening" ? t("반스를 부르는 중", "Calling Banns")
      : shown === "muted" ? t("마이크 꺼짐", "Muted") : phase === "speaking" ? t("말하는 중", "Speaking")
      : phase === "thinking" ? t("생각하는 중", "Thinking") : t("듣고 있어요", "Listening")}
    note={denied ? t("브라우저에서 마이크를 허용해 주세요.", "Allow the microphone in your browser.") : undefined}
    onMute={() => { active.current?.mute(!muted); setMuted(!muted); }}
    onRetry={denied ? () => setRound((n) => n + 1) : undefined}
    level={() => active.current?.level(phase === "speaking") ?? 0} onEnd={() => void leave()}/>;
}

/** Voice through the browser (or the local speech server): one turn at a time, sentence by sentence. */
export function TurnStage({ speech, busy, mine, banns, onSay, onExit }: {
  speech: Speech; busy: boolean; mine: string; banns: string; onSay: (text: string) => void; onExit: () => void;
}) {
  const [muted, setMuted] = useState(false);
  const [heard, setHeard] = useState("");
  const [micError, setMicError] = useState(false);
  const [round, setRound] = useState(0);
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
    const fail = () => { if (!cancelled) setMicError(true); };
    const stop = speech.listen((said, final) => {
      if (cancelled || committed) return;
      setHeard(said);
      if (final && said.trim()) { committed = true; setHeard(""); onSay(said); }
    }, () => {
      // Silence ended the session: listen again.
      if (!cancelled && !committed) { setHeard(""); setRound((n) => n + 1); }
    }, fail);
    if (!stop) fail();
    return () => { cancelled = true; stop?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listening, round]);
  const phase: Phase = micError ? "error" : speaking && !speech.preparing ? "speaking"
    : busy || speech.preparing || speech.processing ? "thinking" : muted ? "muted" : "listening";
  const [chart, setChart] = useState<ChartView>();
  useEffect(() => { const c = chartAsk(mine); if (c) setChart(c); }, [mine]);
  return <Stage phase={phase} chart={chart} mine={heard || mine} banns={heard ? "" : banns} muted={muted}
    status={micError ? t("마이크를 쓸 수 없어요", "No microphone") : phase === "speaking" ? t("말하는 중", "Speaking")
      : speech.preparing ? t("목소리를 준비하는 중", "Preparing audio") : speech.processing ? t("말씀을 옮겨 적는 중", "Transcribing")
      : phase === "thinking" ? t("생각하는 중", "Thinking") : muted ? t("마이크 꺼짐", "Muted") : t("듣고 있어요", "Listening")}
    note={micError ? t("브라우저에서 마이크를 허용해 주세요.", "Allow the microphone in your browser.")
      : speech.speakerError ? t("소리가 나지 않아요.", "No sound.") : undefined}
    onMute={() => setMuted(!muted)}
    onInterrupt={speaking ? speech.stop : undefined}
    onRetry={micError ? () => { setMicError(false); setMuted(false); } : undefined}
    onEnd={onExit}/>;
}
