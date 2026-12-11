import { useEffect, useId, useRef, useState, type ReactNode } from "react";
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
  useEscape(onClose);
  return (
    <div className="sheet-scrim" onClick={onClose}>
      <div className={`sheet${tall ? " is-tall" : ""}`} role="dialog" aria-modal="true" aria-label={label} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grip" aria-hidden="true" />
        {children}
      </div>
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

export function Donut({ parts, size = 132, children }: { parts: { value: number; color: string }[]; size?: number; children?: ReactNode }) {
  const total = parts.reduce((a, p) => a + p.value, 0) || 1;
  const r = 42;
  const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <div className="donut" style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r={r} fill="none" stroke="var(--soft-2)" strokeWidth="11" />
        {parts.map((p, i) => {
          const len = (p.value / total) * c;
          const gap = parts.length > 1 ? 1.6 : 0;
          const el = (
            <circle
              key={i}
              cx="50"
              cy="50"
              r={r}
              fill="none"
              stroke={p.color}
              strokeWidth="11"
              strokeDasharray={`${Math.max(0, len - gap)} ${c - Math.max(0, len - gap)}`}
              strokeDashoffset={-offset}
              transform="rotate(-90 50 50)"
            />
          );
          offset += len;
          return el;
        })}
      </svg>
      <div className="donut-mid">{children}</div>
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
  const timer = useRef<number | null>(null);
  const start = () => {
    if (disabled) return;
    setHolding(true);
    timer.current = window.setTimeout(() => {
      setHolding(false);
      navigator.vibrate?.(18);
      onDone();
    }, ms);
  };
  const cancel = () => {
    setHolding(false);
    if (timer.current) window.clearTimeout(timer.current);
  };
  useEffect(() => cancel, []);
  return (
    <button
      className={`btn hold is-${tone}${holding ? " is-holding" : ""}`}
      disabled={disabled}
      onPointerDown={start}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if ((e.key === "Enter" || e.key === " ") && !e.repeat) {
          e.preventDefault();
          onDone();
        }
      }}
    >
      <span className="hold-fill" style={{ transitionDuration: holding ? `${ms}ms` : "0.2s" }} />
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

export function Chips<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="chips" role="tablist" aria-label={label}>
      {options.map(([id, text]) => (
        <button key={id} role="tab" aria-selected={value === id} className={value === id ? "on" : ""} onClick={() => onChange(id)}>
          {text}
        </button>
      ))}
    </div>
  );
}
