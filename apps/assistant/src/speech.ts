import { useCallback, useEffect, useRef, useState } from "react";
import { capture, speakLocal } from "./localVoice";
import { getLang, locale } from "./i18n";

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

export function useSpeech(local = false, koreanTts = false) {
  const useLocalTts = koreanTts && getLang() === "ko";
  const cancelLocal = useRef<(() => void) | undefined>(undefined);
  const [processing, setProcessing] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [speakerError, setSpeakerError] = useState(false);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [duration, setDuration] = useState(0);
  const [rate, setRateState] = useState(1);
  const [speakerOn, setSpeakerOn] = useState(true);
  const text = useRef("");
  const turn = useRef(0);
  const tick = useRef<number | null>(null);
  const canSpeak = useLocalTts || typeof window !== "undefined" && !!window.speechSynthesis && "SpeechSynthesisUtterance" in window;

  const clearTick = () => {
    ++turn.current;
    setPreparing(false);
    cancelLocal.current?.();
    cancelLocal.current = undefined;
    if (tick.current !== null) window.clearInterval(tick.current);
    tick.current = null;
  };

  const startAt = useCallback(
    (seconds: number, r: number) => {
      clearTick();
      if (!useLocalTts) window.speechSynthesis?.cancel();
      const from = Math.max(0, Math.floor(seconds * CHARS_PER_SEC));
      const rest = text.current.slice(from);
      setElapsed(seconds);
      setSpeakerError(!canSpeak);
      if (!canSpeak || !rest) {
        setPlaying(false);
        return;
      }
      const sequence = turn.current;
      const total = text.current.length / CHARS_PER_SEC;
      const finish = (failed = false) => {
        if (sequence !== turn.current) return;
        setSpeakerError(failed);
        clearTick();
        setElapsed(total);
        setPlaying(false);
      };
      // Let the actual voice finish before reopening the mic. A cancelled previous
      // utterance may dispatch its end event after the next one has started.
      setPlaying(true);
      let began = useLocalTts ? 0 : performance.now();
      tick.current = window.setInterval(() => {
        if (!began) return;
        const secondsPlayed = (performance.now() - began) / 1000;
        setElapsed(Math.min(total, seconds + secondsPlayed * r));
        if (!useLocalTts && secondsPlayed > 5 && !window.speechSynthesis.speaking && !window.speechSynthesis.pending) finish();
      }, 250);
      if (useLocalTts) {
        setPreparing(true);
        cancelLocal.current = speakLocal(rest, r, () => {
          if (turn.current !== sequence) return;
          began = performance.now();
          setPreparing(false);
        }, finish);
        return;
      }
      const u = new SpeechSynthesisUtterance(rest);
      u.lang = locale();
      u.rate = r;
      u.onend = () => finish();
      u.onerror = () => finish(true);
      window.speechSynthesis.speak(u);
    },
    [canSpeak, useLocalTts],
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

  /**
   * Speaks a reply while it is still being written: call with each new sentence, then once with `last`.
   * An interruption (`stop`) drops the rest of that reply. The local voice needs the whole text, so it waits.
   */
  const feeding = useRef<{ id: string; turn: number; left: number; done: boolean } | undefined>(undefined);
  const feed = useCallback((id: string, part: string, last = false) => {
    if (useLocalTts || !canSpeak) return;
    let f = feeding.current;
    if (f?.id !== id) {
      clearTick();
      window.speechSynthesis.cancel();
      f = feeding.current = { id, turn: turn.current, left: 0, done: false };
      text.current = "";
      setSpeakerError(false);
      setCurrentId(id);
    }
    if (f.turn !== turn.current) return;
    const mine = f;
    const close = (failed = false) => {
      if (mine.turn !== turn.current) return;
      if (failed) setSpeakerError(true);
      if (mine.left > 0 || !mine.done) return;
      clearTick();
      setPlaying(false);
    };
    f.done ||= last;
    if (part.trim()) {
      text.current += part;
      f.left++;
      setPlaying(true);
      const u = new SpeechSynthesisUtterance(part.trim());
      u.lang = locale();
      u.rate = rate;
      u.onend = () => { mine.left--; close(); };
      u.onerror = () => { mine.left--; close(true); };
      window.speechSynthesis.speak(u);
    }
    if (last) {
      setDuration(text.current.length / CHARS_PER_SEC);
      close();
    }
  }, [canSpeak, rate, useLocalTts]);

  const pause = useCallback(() => {
    clearTick();
    if (!useLocalTts) window.speechSynthesis?.cancel();
    setPlaying(false);
  }, [canSpeak, useLocalTts]);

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
    if (!useLocalTts) window.speechSynthesis?.cancel();
    setPlaying(false);
    setCurrentId(null);
    setElapsed(0);
  }, [canSpeak, useLocalTts]);

  useEffect(() => () => stop(), [stop]);

  const listen = useCallback((onText: (t: string, final: boolean) => void, onEnd: () => void, onError?: (why: ListenFault) => void) => {
    const fault = (why: ListenFault) => (onError ? onError(why) : onEnd());
    if (local) {
      setProcessing(false);
      const cancel = capture(onText, onEnd, () => fault("blocked"), () => setProcessing(true));
      return () => { cancel(); setProcessing(false); };
    }
    const R = getRecognition();
    if (!R) { fault("unsupported"); return null; }
    const r = new R();
    r.lang = locale();
    r.interimResults = true;
    r.continuous = false;
    let last = "", closed = false;
    r.onresult = (e) => {
      let t = "";
      let final = false;
      for (let i = 0; i < e.results.length; i++) {
        t += e.results[i][0].transcript;
        if (e.results[i].isFinal) final = true;
      }
      last = t;
      closed ||= final;
      onText(t, final);
    };
    let failed = false;
    r.onerror = (event) => {
      if (failed) return;
      failed = true;
      const why = (event as {error?: string})?.error;
      if (why === "no-speech" || why === "aborted") onEnd();
      else fault(why === "not-allowed" || why === "audio-capture" ? "blocked"
        : why === "service-not-allowed" || why === "language-not-supported" ? "unsupported" : "failed");
    };
    r.onend = () => {
      if (failed) return;
      // Some browsers (Safari on a phone) stop listening without ever marking the words as final.
      // What was heard is what was said: it is not thrown away.
      if (!closed && last.trim()) onText(last, true);
      else onEnd();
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
      fault("blocked");
    }, 12000);
    try {
      r.start();
    } catch {
      window.clearTimeout(watchdog);
      fault("failed");
      return null;
    }
    return () => {
      window.clearTimeout(watchdog);
      failed = true;
      r.abort();
    };
  }, [local]);

  /** A phone's browser lets a page speak only after a tap has spoken once: call this inside the tap. */
  const prime = useCallback(() => {
    if (useLocalTts || !canSpeak) return;
    const u = new SpeechSynthesisUtterance(" ");
    u.volume = 0;
    window.speechSynthesis.speak(u);
  }, [canSpeak, useLocalTts]);

  return {
    prime,
    local, processing, preparing, speakerError,
    currentId,
    playing,
    elapsed,
    duration,
    rate,
    speakerOn,
    setSpeakerOn,
    say,
    feed: useLocalTts || !canSpeak ? undefined : feed,
    pause,
    resume,
    skip,
    cycleRate,
    stop,
    listen,
    canSpeak,
    canListen: local || typeof window !== "undefined" && !!getRecognition(),
  };
}

export type Speech = ReturnType<typeof useSpeech>;
/** Why listening could not go on: the browser has no speech recognition, the microphone is refused, or it broke. */
export type ListenFault = "unsupported" | "blocked" | "failed";

export function fmtTime(s: number) {
  const t = Math.max(0, Math.round(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
}
