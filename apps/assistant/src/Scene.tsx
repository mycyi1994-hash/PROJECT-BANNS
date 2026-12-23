import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { closes, markPrice, markStream, type Coin } from "@banns/agent/aster";
import { Character } from "./Character";
import { t } from "./i18n";
import { standalone } from "./night/client";

const still = () => !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
export type Line = { price: number; label: string; kind: "entry" | "stop" };

/** The live price of a coin on the exchange: a day of it, then every second. */
export function useFeed(coin: Coin) {
  const [past, setPast] = useState<{ coin: Coin; closes: number[] }>();
  const listeners = useRef(new Set<(n: number) => void>());
  const last = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (standalone) return;
    let on = true, socket: WebSocket | undefined, poll = 0;
    last.current = undefined;
    const load = () => closes(coin).then((x) => on && setPast({ coin, closes: x }), () => undefined);
    const heard = (n: number) => { if (on && n > 0) { last.current = n; listeners.current.forEach((f) => f(n)); } };
    // A slower question when the stream is not allowed through.
    const ask = () => { if (on && !poll) poll = window.setInterval(() => { if (!document.hidden) void markPrice(coin).then(heard, () => undefined); }, 4000); };
    void load();
    try {
      socket = new WebSocket(markStream(coin));
      socket.onmessage = (e) => heard(Number(JSON.parse(String(e.data)).p));
      socket.onerror = socket.onclose = ask;
    } catch { ask(); }
    const again = window.setInterval(() => !document.hidden && void load(), 300_000);
    const seen = () => !document.hidden && void load();
    document.addEventListener("visibilitychange", seen);
    return () => {
      on = false;
      window.clearInterval(again); window.clearInterval(poll);
      document.removeEventListener("visibilitychange", seen);
      if (socket) { socket.onclose = socket.onerror = null; socket.close(); }
    };
  }, [coin]);
  const [listen] = useState(() => (f: (n: number) => void) => { listeners.current.add(f); if (last.current) f(last.current); return () => void listeners.current.delete(f); });
  return { past: past?.coin === coin ? past.closes : undefined, listen, last };
}
export type Feed = ReturnType<typeof useFeed>;

/** Re-renders with the price, for words that follow it. */
export function usePrice(feed: Feed) {
  const [n, set] = useState<number | undefined>(feed.last.current);
  useEffect(() => { set(undefined); return feed.listen(set); }, [feed.listen, feed.past === undefined]);
  return n ?? feed.past?.at(-1);
}

/**
 * Banns lives on the live price: the last day as one line, and Banns sitting where it ends.
 * When the exchange cannot be reached, only Banns is left.
 */
export function Scene({ feed, lines = [], tag, children, onTouch, onPick, band = [0.38, 0.62], size: faceSize = 72 }: {
  feed: Feed; lines?: Line[];
  /** What the line is, said beside Banns. */
  tag?: string; children?: ReactNode; onTouch?: () => void;
  /** Dragging on the picture names a price. */
  onPick?: (price: number) => void;
  band?: [number, number]; size?: number;
}) {
  const bars = feed.past;
  const box = useRef<HTMLDivElement>(null);
  const line = useRef<SVGPathElement>(null), glow = useRef<SVGPathElement>(null), fill = useRef<SVGPathElement>(null);
  const face = useRef<HTMLButtonElement>(null), marks = useRef<(HTMLDivElement | null)[]>([]);
  const size = useRef({ w: 0, h: 0 });
  const live = useRef({ target: 0, shown: 0, progress: 0, lean: 0, frame: 0, lo: 0, hi: 0, of: undefined as number[] | undefined });
  const kick = useRef(() => {});
  const named = useRef(lines);
  named.current = lines;
  const kindOf = lines.map((l) => l.kind + l.price).join();
  useEffect(() => feed.listen((n) => { live.current.target = n; kick.current(); }), [feed.listen, bars]);
  useEffect(() => kick.current(), [kindOf]);

  useLayoutEffect(() => {
    if (!bars) return;
    const s = live.current, calm = still();
    const past = bars;
    const scale = () => {
      const lo = Math.min(...past, s.shown), hi = Math.max(...past, s.shown), span = hi - lo || hi * 0.01;
      // A named price is kept in view unless it would flatten the line.
      const near = named.current.map((l) => l.price).filter((p) => p > lo - span * 1.6 && p < hi + span * 1.6);
      const low = Math.min(lo, ...near), high = Math.max(hi, ...near), pad = (high - low) * 0.08;
      return [low - pad, high + pad];
    };
    const far = !s.shown || Math.abs(past[past.length - 1] / s.shown - 1) > 0.2;
    if (far) { s.target = s.shown = past[past.length - 1]; s.progress = calm ? 1 : 0; [s.lo, s.hi] = scale(); }
    const draw = () => {
      const { w, h } = size.current;
      if (!w || !line.current) return;
      const top = h * band[0], bottom = h * band[1], end = w * (w > 700 ? 0.86 : 0.76);
      const values = [...past.slice(0, -1), s.shown], n = values.length;
      const x = (i: number) => -4 + ((end + 4) * i) / (n - 1), y = (v: number) => top + ((s.hi - v) / (s.hi - s.lo)) * (bottom - top);
      const upTo = s.progress * (n - 1), whole = Math.floor(upTo), part = upTo - whole;
      let px = x(0), py = y(values[0]), d = `M${px.toFixed(1)} ${py.toFixed(1)}`;
      const to = (nx: number, ny: number) => { const m = (px + nx) / 2; d += `C${m.toFixed(1)} ${py.toFixed(1)} ${m.toFixed(1)} ${ny.toFixed(1)} ${nx.toFixed(1)} ${ny.toFixed(1)}`; px = nx; py = ny; };
      for (let i = 1; i <= whole; i++) to(x(i), y(values[i]));
      if (part > 0 && whole + 1 < n) to(x(whole) + (x(whole + 1) - x(whole)) * part, y(values[whole] + (values[whole + 1] - values[whole]) * part));
      line.current.setAttribute("d", d);
      glow.current!.setAttribute("d", d);
      fill.current!.setAttribute("d", `${d}L${px} ${h}L-4 ${h}Z`);
      face.current!.style.transform = `translate(${px.toFixed(1)}px,${py.toFixed(1)}px) translate(-50%,-50%) rotate(${s.lean.toFixed(2)}deg)`;
      named.current.forEach((l, k) => {
        const el = marks.current[k];
        if (el) el.style.transform = `translateY(${Math.max(top - 34, Math.min(bottom + 44, h - 16, y(l.price))).toFixed(1)}px)`;
      });
    };
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(64, now - last);
      last = now;
      if (s.progress < 1) s.progress = Math.min(1, s.progress + dt / 1500);
      const before = s.shown, k = calm ? 1 : 1 - Math.exp(-dt / 180);
      s.shown += (s.target - s.shown) * k;
      const [lo, hi] = scale();
      s.lo += (lo - s.lo) * k;
      s.hi += (hi - s.hi) * k;
      const pull = calm ? 0 : Math.max(-9, Math.min(9, (-(s.shown - before) / (s.hi - s.lo)) * 900));
      s.lean += (pull - s.lean) * 0.12;
      draw();
      const settled = Math.abs(lo - s.lo) + Math.abs(hi - s.hi) < (s.hi - s.lo) * 1e-3;
      const resting = settled && s.progress === 1 && Math.abs(s.target - s.shown) < (s.hi - s.lo) * 1e-4 && Math.abs(s.lean) < 0.05;
      s.frame = resting ? 0 : requestAnimationFrame(step);
    };
    kick.current = () => { if (!s.frame && !document.hidden) { last = performance.now(); s.frame = requestAnimationFrame(step); } };
    const fit = () => { const el = box.current; if (el) { size.current = { w: el.clientWidth, h: el.clientHeight }; draw(); } };
    fit();
    kick.current();
    const o = new ResizeObserver(fit);
    o.observe(box.current!);
    return () => { o.disconnect(); cancelAnimationFrame(s.frame); s.frame = 0; kick.current = () => {}; };
  }, [bars, band[0], band[1]]);

  const pick = (e: PointerEvent) => {
    const { h } = size.current, s = live.current;
    if (!onPick || !s.hi || !box.current) return;
    const at = (e.clientY - box.current.getBoundingClientRect().top - h * band[0]) / (h * (band[1] - band[0]));
    onPick(s.hi - Math.max(-0.12, Math.min(1.12, at)) * (s.hi - s.lo));
  };
  return <div className={"scene" + (bars ? " has-line" : "")} ref={box}>
    <svg className="scene-line scene-light" width="100%" height="100%" aria-hidden="true">
      <defs><linearGradient id="scene-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fcd535" stopOpacity="0.2"/><stop offset="0.62" stopColor="#fcd535" stopOpacity="0"/></linearGradient></defs>
      <path ref={fill} fill="url(#scene-fill)"/>
    </svg>
    <svg className="scene-line" width="100%" height="100%" aria-hidden="true">
      <path ref={glow} className="scene-glow"/>
      <path ref={line} className="scene-stroke"/>
    </svg>
    {bars && lines.map((l, k) => <div key={l.kind} className={"scene-mark is-" + l.kind} ref={(el) => { marks.current[k] = el; }}><span>{l.label}</span></div>)}
    {onPick && bars && <div className="scene-pick" style={{ top: `${band[0] * 100 - 5}%`, height: `${(band[1] - band[0]) * 100 + 10}%` }}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); pick(e); }} onPointerMove={(e) => e.buttons && pick(e)}/>}
    <button className="scene-banns" ref={face} aria-label={t("반스에게 말 걸기", "Talk to Banns")} onClick={onTouch} disabled={!onTouch} tabIndex={-1}>
      <Character plain size={faceSize} color="#fcd535"/>
      {tag && bars && <span className="scene-tag">{tag}</span>}
    </button>
    {children}
  </div>;
}

/** Where the call's face grows from, and goes back to. */
export function openFrom() {
  const main = document.querySelector(".main")?.getBoundingClientRect(), banns = document.querySelector(".scene-banns")?.getBoundingClientRect();
  const root = document.documentElement.style;
  if (!main || !banns) return void (root.removeProperty("--cx"), root.removeProperty("--cy"));
  root.setProperty("--cx", `${banns.left + banns.width / 2 - main.left}px`);
  root.setProperty("--cy", `${banns.top + banns.height / 2 - main.top}px`);
}
