import { useCallback, useEffect, useRef, useState } from "react";
import { locale } from "./i18n";

const RATES = [1, 1.25, 1.5, 2, 0.75];
const CHARS_PER_SEC = 7; // rough Korean speaking pace at 1x

type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onaudiostart: (() => void) | null;
  onerror: ((e?: unknown) => void) | null;
};

function getRecognition(): (new () => Recognition) | null {
  const w = window as unknown as Record<string, unknown>;
  return (w.SpeechRecognition || w.webkitSpeechRecognition || null) as (new () => Recognition) | null;
}

export function useSpeech() {
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [duration, setDuration] = useState(0);
  const [rate, setRateState] = useState(1);
  const [speakerOn, setSpeakerOn] = useState(true);
  const text = useRef("");
  const turn = useRef(0);
  const tick = useRef<number | null>(null);
  const canSpeak = typeof window !== "undefined" && !!window.speechSynthesis && "SpeechSynthesisUtterance" in window;

  const clearTick = () => {
    ++turn.current;
    if (tick.current !== null) window.clearInterval(tick.current);
    tick.current = null;
  };

  const startAt = useCallback(
    (seconds: number, r: number) => {
      clearTick();
      if (canSpeak) window.speechSynthesis.cancel();
      const from = Math.max(0, Math.floor(seconds * CHARS_PER_SEC));
      const rest = text.current.slice(from);
      setElapsed(seconds);
      if (!canSpeak || !rest) {
        setPlaying(false);
        return;
      }
      const sequence = turn.current;
      const u = new SpeechSynthesisUtterance(rest);
      u.lang = locale();
      u.rate = r;
      const total = text.current.length / CHARS_PER_SEC;
      const finish = () => {
        if (sequence !== turn.current) return;
        clearTick();
        setElapsed(total);
        setPlaying(false);
      };
      // Let the actual voice finish before reopening the mic. A cancelled previous
      // utterance may dispatch its end event after the next one has started.
      u.onend = finish;
      u.onerror = finish;
      setPlaying(true);
      const began = performance.now();
      tick.current = window.setInterval(() => {
        const secondsPlayed = (performance.now() - began) / 1000;
        setElapsed(Math.min(total, seconds + secondsPlayed * r));
        if (secondsPlayed > 5 && !window.speechSynthesis.speaking && !window.speechSynthesis.pending) finish();
      }, 250);
      window.speechSynthesis.speak(u);
    },
    [canSpeak],
  );

  const say = useCallback(
    (id: string, t: string) => {
      text.current = t.replace(/^## /gm, "").replace(/^-> /gm, "").replace(/^- /gm, "").replace(/\*\*/g, "");
      setCurrentId(id);
      setDuration(text.current.length / CHARS_PER_SEC);
      startAt(0, rate);
    },
    [rate, startAt],
  );

  const pause = useCallback(() => {
    clearTick();
    if (canSpeak) window.speechSynthesis.cancel();
    setPlaying(false);
  }, [canSpeak]);

  const resume = useCallback(() => startAt(elapsed >= duration ? 0 : elapsed, rate), [elapsed, duration, rate, startAt]);

  const skip = useCallback(
    (delta: number) => {
      const to = Math.min(duration, Math.max(0, elapsed + delta));
      if (playing) startAt(to, rate);
      else setElapsed(to);
    },
    [duration, elapsed, playing, rate, startAt],
  );

  const cycleRate = useCallback(() => {
    const next = RATES[(RATES.indexOf(rate) + 1) % RATES.length];
    setRateState(next);
    if (playing) startAt(elapsed, next);
  }, [rate, playing, elapsed, startAt]);

  const stop = useCallback(() => {
    clearTick();
    if (canSpeak) window.speechSynthesis.cancel();
    setPlaying(false);
    setCurrentId(null);
    setElapsed(0);
  }, [canSpeak]);

  useEffect(() => () => stop(), [stop]);

  const listen = useCallback((onText: (t: string, final: boolean) => void, onEnd: () => void, onError?: () => void) => {
    const R = getRecognition();
    if (!R) return null;
    const r = new R();
    r.lang = locale();
    r.interimResults = true;
    r.continuous = false;
    r.onresult = (e) => {
      let t = "";
      let final = false;
      for (let i = 0; i < e.results.length; i++) {
        t += e.results[i][0].transcript;
        if (e.results[i].isFinal) final = true;
      }
      onText(t, final);
    };
    let failed = false;
    r.onerror = () => {
      failed = true;
      (onError ?? onEnd)();
    };
    r.onend = () => {
      if (!failed) onEnd();
    };
    // If the microphone never opens (no permission, no device, headless), treat it as an error.
    let audio = false;
    r.onaudiostart = () => {
      audio = true;
    };
    const watchdog = window.setTimeout(() => {
      if (audio || failed) return;
      failed = true;
      r.abort();
      (onError ?? onEnd)();
    }, 1500);
    try {
      r.start();
    } catch {
      window.clearTimeout(watchdog);
      return null;
    }
    return () => {
      window.clearTimeout(watchdog);
      failed = true;
      r.abort();
    };
  }, []);

  return {
    currentId,
    playing,
    elapsed,
    duration,
    rate,
    speakerOn,
    setSpeakerOn,
    say,
    pause,
    resume,
    skip,
    cycleRate,
    stop,
    listen,
    canSpeak,
    canListen: typeof window !== "undefined" && !!getRecognition(),
  };
}

export type Speech = ReturnType<typeof useSpeech>;

export function fmtTime(s: number) {
  const t = Math.max(0, Math.round(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
}
