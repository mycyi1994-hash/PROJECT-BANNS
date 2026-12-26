import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent as RKeyboardEvent, type PointerEvent as RPointerEvent, type ReactNode, type RefObject } from "react";
import { useBack } from "./back";
import { IconFinger, IconX } from "./icons";
import { t } from "./i18n";
import { logos, tokenLogos, type LogoId } from "./logos";
import type { TokenId } from "./model";

export function Logo({ id, size = 40 }: { id: LogoId; size?: number }) {
  return <img className="logo" src={logos[id]} width={size} height={size} alt="" style={{ borderRadius: size * 0.3 }} />;
}

export function TokenIcon({ token, size = 36 }: { token: TokenId; size?: number }) {
  return <img className="token" src={tokenLogos[token]} width={size} height={size} alt="" />;
}

/** The Banns diamond. */
export function Gem({ size = 12, className = "" }: { size?: number; className?: string }) {
  return <i className={`gem ${className}`} style={{ width: size, height: size, borderRadius: Math.max(2, size * 0.24) }} aria-hidden="true" />;
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: () => void; label: string }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} className={`toggle${on ? " is-on" : ""}`} onClick={onChange}>
      <span />
    </button>
  );
}

export function useEscape(onClose: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
}

/** Leaves a copy of the element behind for a moment when it unmounts, so it can animate out
    (styled by `.is-leaving`). Callers do not have to delay their own state for an exit animation. */
export function useLeave(ref: RefObject<HTMLElement | null>, ms = 260) {
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    return () => {
      const parent = node.parentNode;
      if (!parent || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
      const ghost = node.cloneNode(true) as HTMLElement;
      const tops = [...node.querySelectorAll<HTMLElement>("*")].map((el) => el.scrollTop);
      const next = node.nextSibling;
      // Only once the original is really gone (a development double-mount keeps it).
      queueMicrotask(() => {
        if (node.isConnected || !parent.isConnected) return;
        ghost.classList.add("is-leaving");
        ghost.setAttribute("aria-hidden", "true");
        ghost.inert = true;
        parent.insertBefore(ghost, next && next.parentNode === parent ? next : null);
        ghost.querySelectorAll<HTMLElement>("*").forEach((el, i) => tops[i] && (el.scrollTop = tops[i]));
        window.setTimeout(() => ghost.remove(), ms);
      });
    };
  }, [ref, ms]);
}

const FOCUSABLE = 'button:not(:disabled), a[href], input:not(:disabled), textarea:not(:disabled), select:not(:disabled), summary, [tabindex]:not([tabindex="-1"])';

export function Sheet({
  label,
  onClose,
  children,
  tall,
}: {
  label: string;
  onClose: () => void;
  children: ReactNode;
  tall?: boolean;
}) {
  const scrim = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; t: number; dy: number } | null>(null);
  useEscape(onClose);
  useBack(true, onClose);
  useLeave(scrim);

  // Keyboard focus moves into the sheet and returns to where it was.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const el = sheet.current;
    if (el && !el.contains(document.activeElement)) el.focus({ preventScroll: true });
    return () => {
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
  }, []);

  const onKeyDown = (e: RKeyboardEvent) => {
    if (e.key !== "Tab" || !sheet.current) return;
    const items = [...sheet.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null);
    if (!items.length) return e.preventDefault();
    const first = items[0];
    const last = items[items.length - 1];
    const at = document.activeElement;
    if (e.shiftKey && (at === first || at === sheet.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (at === last || !sheet.current.contains(at))) {
      e.preventDefault();
      first.focus();
    }
  };

  // Drag the handle or the header down to close.
  const onPointerDown = (e: RPointerEvent<HTMLDivElement>) => {
    const target = e.target as Element;
    if (!target.closest(".sheet-handle, .sheet-head") || target.closest("button, a, input, textarea, select")) return;
    drag.current = { y: e.clientY, t: performance.now(), dy: 0 };
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.style.transition = "none";
  };
  const onPointerMove = (e: RPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    d.dy = Math.max(0, e.clientY - d.y);
    e.currentTarget.style.transform = `translateY(${d.dy}px)`;
  };
  const onPointerEnd = (e: RPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    const el = e.currentTarget;
    const speed = d.dy / Math.max(1, performance.now() - d.t);
    const settle = () => {
      el.style.transition = "";
      el.style.transform = "";
    };
    if (e.type !== "pointercancel" && (d.dy > 90 || (d.dy > 24 && speed > 0.5))) {
      onClose();
      window.setTimeout(() => el.isConnected && settle(), 80);
    } else settle();
  };

  return (
    <div className="sheet-scrim" ref={scrim} onClick={onClose}>
      <div
        className={`sheet${tall ? " is-tall" : ""}`}
        ref={sheet}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
      >
        <div className="sheet-handle" aria-hidden="true">
          <i className="sheet-grip" />
        </div>
        {children}
      </div>
    </div>
  );
}

/** The dim layer behind the side menu. Fades out when it goes. */
export function Scrim({ onClick }: { onClick: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useLeave(ref, 220);
  return <div className="scrim" ref={ref} onClick={onClick} />;
}

/** A short message at the bottom. Fades out when it goes. */
export function Toast({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLeave(ref, 220);
  return (
    <div className="toast" role="status" ref={ref}>
      {children}
    </div>
  );
}

export function SheetHead({ title, lead, onClose }: { title: ReactNode; lead?: ReactNode; onClose: () => void }) {
  return (
    <div className="sheet-head">
      {lead}
      <b>{title}</b>
      <button className="round-btn small" aria-label={t("닫기", "Close")} onClick={onClose}>
        <IconX size={18} />
      </button>
    </div>
  );
}

function path(points: number[], w: number, h: number, pad = 2) {
  const max = Math.max(...points);
  const min = Math.min(...points);
  const span = max - min || 1;
  return points.map((v, i) => [(i / (points.length - 1)) * w, pad + (1 - (v - min) / span) * (h - pad * 2)] as const);
}

export function Spark({ points, up, width = 64, height = 26 }: { points: number[]; up: boolean; width?: number; height?: number }) {
  const pts = path(points, 100, 30);
  const d = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  return (
    <svg viewBox="0 0 100 30" className="spark" style={{ width, height }} preserveAspectRatio="none" aria-hidden="true">
      <path d={d} fill="none" stroke={up ? "var(--up)" : "var(--down)"} strokeWidth="1.8" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

/** Line with a soft fill under it. `mark` draws a dashed level, e.g. a liquidation price. */
export function AreaChart({
  points,
  tone = "gold",
  height = 120,
  mark,
}: {
  points: number[];
  tone?: "gold" | "up" | "down";
  height?: number;
  mark?: { at: number; label: string };
}) {
  const id = useId();
  const w = 320;
  const pts = path(points, w, height, 8);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const area = `${line} L${w},${height} L0,${height} Z`;
  const color = tone === "gold" ? "var(--y-deep)" : tone === "up" ? "var(--up)" : "var(--down)";
  const [lx, ly] = pts[pts.length - 1];
  return (
    <div className="area" style={{ height }}>
      <svg viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={color} stopOpacity="0.28" />
            <stop offset="1" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={area} fill={`url(#${id})`} />
        <path d={line} fill="none" stroke={color} strokeWidth="2.2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
        {mark && <line x1="0" x2={w} y1={mark.at * height} y2={mark.at * height} stroke="var(--down)" strokeWidth="1.2" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />}
      </svg>
      <span className="area-dot" style={{ left: `${(lx / w) * 100}%`, top: ly, background: color }} />
      {mark && (
        <span className="area-mark" style={{ top: mark.at * height }}>
          {mark.label}
        </span>
      )}
    </div>
  );
}

export function Ring({ value, size = 56, tone = "gold", children }: { value: number; size?: number; tone?: "gold" | "down" | "up"; children?: ReactNode }) {
  const r = 44;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value));
  return (
    <div className="ring" style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r={r} fill="none" stroke="var(--soft-2)" strokeWidth="10" />
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke={tone === "gold" ? "var(--y-deep)" : tone === "up" ? "var(--up)" : "var(--down)"}
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={`${v * c} ${c}`}
          transform="rotate(-90 50 50)"
          style={{ transition: "stroke-dasharray 0.6s ease" }}
        />
      </svg>
      <div className="ring-mid">{children}</div>
    </div>
  );
}

export function Meter({ value, tone = "gold", label }: { value: number; tone?: "gold" | "up" | "down" | "warn"; label?: string }) {
  const v = Math.max(0, Math.min(1, value));
  return (
    <div className={`meter is-${tone}`} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v * 100)} aria-label={label}>
      <i style={{ width: `${v * 100}%` }} />
    </div>
  );
}

export function Stars({ level }: { level: number }) {
  return (
    <span className="stars" aria-label={t(`중요도 ${level}`, `Importance ${level} of 3`)}>
      {"★".repeat(level)}
      <span className="stars-off">{"★".repeat(3 - level)}</span>
    </span>
  );
}

/** Animates a number toward its target so changes read as movement, not a jump. */
export function useCountUp(target: number, ms = 600) {
  const [v, setV] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    const start = performance.now();
    const a = from.current;
    if (Math.abs(target - a) < 1e-9) return;
    let raf = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / ms);
      const eased = 1 - Math.pow(1 - k, 3);
      const cur = a + (target - a) * eased;
      from.current = cur;
      setV(cur);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}

/** Press and hold to confirm. Enter or Space confirms at once for keyboard users. */
export function HoldButton({
  label,
  onDone,
  ms = 900,
  tone = "yellow",
  disabled,
  icon = true,
}: {
  label: string;
  onDone: () => void;
  ms?: number;
  tone?: "yellow" | "danger" | "dark";
  disabled?: boolean;
  icon?: boolean;
}) {
  const [holding, setHolding] = useState(false);
  const [nudge, setNudge] = useState(false);
  const timer = useRef<number | null>(null);
  const since = useRef(0);
  const start = () => {
    if (disabled) return;
    setHolding(true);
    setNudge(false);
    since.current = performance.now();
    timer.current = window.setTimeout(() => {
      timer.current = null;
      setHolding(false);
      navigator.vibrate?.(18);
      onDone();
    }, ms);
  };
  const cancel = () => {
    setHolding(false);
    if (!timer.current) return;
    window.clearTimeout(timer.current);
    timer.current = null;
    // Let go too early: show that it wants a longer press.
    if (performance.now() - since.current < ms) {
      setNudge(true);
      navigator.vibrate?.([8, 40, 8]);
    }
  };
  useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current);
    },
    [],
  );
  return (
    <button
      className={`btn hold is-${tone}${holding ? " is-holding" : ""}${nudge ? " is-nudge" : ""}`}
      disabled={disabled}
      onPointerDown={start}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onAnimationEnd={(e) => e.animationName === "nudge" && setNudge(false)}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if ((e.key === "Enter" || e.key === " ") && !e.repeat) {
          e.preventDefault();
          onDone();
        }
      }}
    >
      <span className="hold-fill" style={{ transitionDuration: holding ? `${ms}ms` : undefined, ["--hold-ms" as string]: `${ms}ms` }} />
      {icon && <IconFinger size={18} />}
      <span>{label}</span>
    </button>
  );
}

export function Empty({ title, sub, children }: { title: string; sub?: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <Gem size={22} className="soft" />
      <b>{title}</b>
      {sub && <p>{sub}</p>}
      {children}
    </div>
  );
}

/** One of a few choices, all visible: the thumb slides to the one picked. */
export function Segmented<T extends string | number>({ value, options, onChange, label }: { value: T; options: [T, ReactNode][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label} style={{ "--n": options.length, "--i": options.findIndex(([id]) => id === value) } as CSSProperties}>
      {options.map(([id, text]) => (
        <button key={id} type="button" role="radio" aria-checked={value === id} onClick={() => onChange(id)}>
          {text}
        </button>
      ))}
    </div>
  );
}
