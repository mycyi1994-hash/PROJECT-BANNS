import { NightLink } from "./NightLink";
import { remote } from "./night/client";
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { useApp, type View } from "./app-context";
import { Character } from "./Character";
import { IconBolt, IconChevronRight } from "./icons";
import { num, t, tx, usd } from "./i18n";
import { useJournal, weekStats } from "./journal";
import { tokenLogos, type LogoId } from "./logos";
import { pnl, type TokenId } from "./model";
import { useStore } from "./store";
import { tourSeen } from "./Tour";
import { Gem, Logo, TokenIcon, useCountUp } from "./ui";

const GOLD = "#f3ba2f";
const signed = (n: number, d = 2) => `${n >= 0 ? "+" : "-"}$${num(Math.abs(n), d)}`;
const still = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

type Scene = {
  id: string;
  tag: ReactNode;
  /** The headline number and how to write it. Example scenes add `step` once per loop. */
  amount: number;
  step?: number;
  fmt: (n: number) => string;
  tone?: "up" | "down";
  to: View;
  art: ReactNode;
  /** Loop length in ms, for example scenes that count up. */
  every?: number;
};

function Tile({ children, sub, tone }: { children: ReactNode; sub?: string; tone?: "foe" }) {
  return (
    <>
      <span className={`node-tile${tone ? ` is-${tone}` : ""}`}>{children}</span>
      {sub && <span className="node-sub">{sub}</span>}
    </>
  );
}

function Burst({ n }: { n: number }) {
  return (
    <span className="burst" aria-hidden="true">
      {Array.from({ length: n }, (_, i) => (
        <i key={i} style={{ "--a": `${(360 / n) * i}deg` } as CSSProperties} />
      ))}
    </span>
  );
}

/** The mascot carries something from the left node to the right one and comes back with the result. */
function Shuttle(p: { left: ReactNode; right: ReactNode; out?: ReactNode; back?: ReactNode; gain?: string; tone?: "up" | "down"; fast?: boolean }) {
  const win = !!p.gain && p.tone !== "down";
  return (
    <div className={`shuttle${p.fast ? " is-fast" : ""}`}>
      <span className="track">
        {win && (
          <>
            <i />
            <i />
            <i />
          </>
        )}
      </span>
      <i className="ground" />
      <div className="node is-l">
        {p.left}
        {win && <Burst n={p.fast ? 16 : 12} />}
      </div>
      <div className="node is-r">{p.right}</div>
      {p.gain && <b className={`gain ${p.tone ?? "up"}`}>{p.gain}</b>}
      <div className="runner">
        {p.out && <span className="cargo is-out">{p.out}</span>}
        {p.back && <span className="cargo is-back">{p.back}</span>}
        <Character color={GOLD} size={140} />
      </div>
    </div>
  );
}

/** The mascot walks the price line back and forth. */
function Ride({ points, tone }: { points: number[]; tone: "up" | "down" }) {
  // Keep the first line we were given: the market ticks every few seconds and the walk should not restart.
  const [line] = useState(() => {
    const lo = Math.min(...points);
    const span = Math.max(...points) - lo || 1;
    return points.map((v, i) => ({ x: 16 + (68 * i) / (points.length - 1), y: 76 - ((v - lo) / span) * 38 }));
  });
  const rider = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = rider.current;
    if (!el || still() || !el.animate) return;
    const a = el.animate(
      line.map((q) => ({ left: `${q.x}%`, top: `${q.y}%` })),
      { duration: 3400, iterations: Infinity, direction: "alternate", easing: "ease-in-out" },
    );
    // Look where it is going: right on the way out, left on the way back.
    const look = (x: number) => ({ transform: `translateX(${x}px)` });
    const face = el.querySelector(".character-face")?.animate(
      [look(16), { ...look(16), offset: 0.44 }, { ...look(-16), offset: 0.56 }, { ...look(-16), offset: 0.94 }, look(16)],
      { duration: 6800, iterations: Infinity, easing: "ease-in-out" },
    );
    return () => {
      a.cancel();
      face?.cancel();
    };
  }, [line]);
  const d = line.map((q, i) => `${i ? "L" : "M"}${q.x.toFixed(1)} ${q.y.toFixed(1)}`).join("");
  const last = line[line.length - 1];
  return (
    <div className={`ride is-${tone}`}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <path className="ride-area" d={`${d}L${last.x} 100L${line[0].x} 100Z`} />
        <path className="ride-line" d={d} pathLength={100} />
        <path className="ride-glint" d={d} pathLength={100} />
      </svg>
      {tone === "up" &&
        [0.3, 0.55, 0.8].map((k, i) => {
          const q = line[Math.round(k * (line.length - 1))];
          return <i key={k} className="ride-pop" style={{ left: `${q.x}%`, top: `${q.y}%`, animationDelay: `${0.5 + i * 0.9}s` }} />;
        })}
      <i className="ride-now" style={{ left: `${last.x}%`, top: `${last.y}%` }} />
      <div className="rider" ref={rider} style={{ left: `${last.x}%`, top: `${last.y}%` }}>
        <Character color={GOLD} size={104} />
      </div>
    </div>
  );
}

/** Something comes for the vault; the mascot steps in and it bounces off. */
function Guard() {
  return (
    <div className="ov-guard">
      <i className="ground" />
      <div className="node is-l">
        <Tile>
          <Gem size={32} />
        </Tile>
      </div>
      <div className="node is-r">
        <Tile tone="foe">
          <IconBolt size={32} />
        </Tile>
      </div>
      <i className="shot is-3" />
      <i className="shot is-2" />
      <i className="shot" />
      <i className="ov-ring" />
      <i className="ov-ring is-2" />
      <span className="sparks" aria-hidden="true">
        {Array.from({ length: 10 }, (_, i) => (
          <i key={i} style={{ "--a": `${36 * i}deg` } as CSSProperties} />
        ))}
      </span>
      <div className="runner">
        <Character color={GOLD} size={124} />
      </div>
    </div>
  );
}

const coin = (token: TokenId) => <TokenIcon token={token} size={40} />;
const isToken = (x: string): x is TokenId => x in tokenLogos;

function useRealScenes(): Scene[] {
  const s = useStore();
  const w = weekStats(useJournal());
  const list: Scene[] = [];
  const cex = s.venues.find((v) => v.connected && v.kind === "cex") ?? s.venues.find((v) => v.connected);

  if (w.trades.length && cex) {
    const tone = w.net >= 0 ? "up" : "down";
    list.push({
      id: "week",
      tag: t("지난주", "Last week"),
      amount: w.net,
      fmt: signed,
      tone,
      to: "journal",
      art: (
        <Shuttle
          left={
            <Tile>
              <Gem size={32} />
            </Tile>
          }
          right={
            <Tile>
              <Logo id={cex.id} size={52} />
            </Tile>
          }
          out={tone === "up" ? undefined : coin("USDC")}
          back={tone === "up" ? coin("USDC") : undefined}
          gain={tone === "up" ? "+" : "−"}
          tone={tone}
        />
      ),
    });
  }

  for (const p of s.positions.slice(0, 2)) {
    const v = pnl(p, s.price(p.symbol));
    list.push({
      id: p.id,
      tag: (
        <>
          <TokenIcon token={p.symbol} size={18} /> {p.symbol} {p.side === "long" ? t("롱", "long") : t("숏", "short")}
        </>
      ),
      amount: v,
      fmt: signed,
      tone: v >= 0 ? "up" : "down",
      to: "portfolio",
      art: <Ride points={s.market[p.symbol].points} tone={v >= 0 ? "up" : "down"} />,
    });
  }

  const swap = s.activity.find((a) => a.kind === "approved" && /→/.test(tx(a.title)));
  const pair = swap && /([A-Z]{3,4})[^→]*→[^A-Z]*([A-Z]{3,4})/.exec(tx(swap.title));
  if (swap && pair && isToken(pair[1]) && isToken(pair[2])) {
    const got = parseFloat((swap.amount ?? "").replace(/[^\d.]/g, "")) || 0;
    const digits = /\.(\d+)/.exec(swap.amount ?? "")?.[1].length ?? 0;
    list.push({
      id: swap.id,
      tag: t("스왑", "Swap"),
      amount: got,
      fmt: (n) => `+${num(n, digits)} ${pair[2]}`,
      to: "activity",
      art: (
        <Shuttle
          left={
            <Tile>
              <TokenIcon token={pair[1]} size={52} />
            </Tile>
          }
          right={
            <Tile>
              <TokenIcon token={pair[2]} size={52} />
            </Tile>
          }
          out={coin(pair[1])}
          back={coin(pair[2])}
        />
      ),
    });
  }

  const stopped = s.activity.filter((a) => a.kind === "blocked");
  if (stopped.length) {
    const kept = stopped.reduce((sum, a) => sum + (parseFloat((a.amount ?? "").replace(/,/g, "")) || 0), 0);
    list.push({
      id: "guard",
      tag: t(`막음 ${stopped.length}건`, `${stopped.length} blocked`),
      amount: kept,
      fmt: (n) => usd(n, 0),
      to: "activity",
      art: <Guard />,
    });
  }
  return s.venues.some((v) => v.connected) ? list : [];
}

/** Shown until something is connected: the same four kinds of scene the real screen has, with made-up numbers. */
function exampleScenes(): Scene[] {
  const climb = Array.from({ length: 32 }, (_, i) => 20 + i * 2.2 + Math.sin(i * 0.9) * 7);
  return [
    {
      id: "x-week",
      tag: t("지난주", "Last week"),
      amount: 212.4,
      fmt: signed,
      tone: "up",
      to: "connect",
      art: (
        <Shuttle
          fast
          left={
            <Tile>
              <Gem size={32} />
            </Tile>
          }
          right={
            <Tile>
              <Logo id={"binance" as LogoId} size={52} />
            </Tile>
          }
          back={coin("USDC")}
          gain="+"
          tone="up"
        />
      ),
    },
    {
      id: "x-long",
      tag: (
        <>
          <TokenIcon token="BTC" size={18} /> BTC {t("롱", "long")}
        </>
      ),
      amount: 128.4,
      step: 6.35,
      fmt: signed,
      tone: "up",
      to: "connect",
      every: 700,
      art: <Ride points={climb} tone="up" />,
    },
    {
      id: "x-swap",
      tag: t("스왑", "Swap"),
      amount: 0.43,
      fmt: (n) => `+${num(n, 2)} BNB`,
      to: "connect",
      art: (
        <Shuttle
          left={
            <Tile>
              <TokenIcon token="USDC" size={52} />
            </Tile>
          }
          right={
            <Tile>
              <TokenIcon token="BNB" size={52} />
            </Tile>
          }
          out={coin("USDC")}
          back={coin("BNB")}
        />
      ),
    },
    {
      id: "x-guard",
      tag: t("금고가 막음", "Vault blocked"),
      amount: 300,
      step: 300,
      fmt: (n) => usd(n, 0),
      to: "connect",
      every: 3000,
      art: <Guard />,
    },
  ];
}

/** Counts up from zero when its scene comes on, then follows the live value. */
function Amount({ scene, loops }: { scene: Scene; loops: number }) {
  const [on, setOn] = useState(false);
  useEffect(() => setOn(true), []);
  const v = useCountUp(on ? scene.amount + loops * (scene.step ?? 0) : 0, 500);
  return (
    <b key={loops} className={`hero-num ${scene.tone ?? ""}${loops ? " is-tick" : ""}`}>
      {scene.fmt(v)}
    </b>
  );
}

export function Overview() {
  const { go, startTour } = useApp();
  const real = useRealScenes();
  // On a server the overview has no account data of its own yet: show the tagged examples, never sample numbers as yours.
  const demo = remote || real.length === 0;
  const scenes = demo ? exampleScenes() : real;
  const [i, setI] = useState(0);
  const [loops, setLoops] = useState(0);
  const at = i % scenes.length;
  const scene = scenes[at];
  const show = (k: number) => {
    setI((k + scenes.length) % scenes.length);
    setLoops(0);
  };

  useEffect(() => {
    if (!scene.every || still()) return;
    const id = window.setInterval(() => setLoops((n) => n + 1), scene.every);
    return () => window.clearInterval(id);
  }, [scene.id, scene.every]);

  // A tap goes on; a sideways drag goes the way it was dragged.
  const downX = useRef<number | null>(null);
  const onUp = (e: PointerEvent) => {
    const dx = downX.current === null ? 0 : e.clientX - downX.current;
    downX.current = null;
    show(dx > 40 ? at - 1 : at + 1);
  };

  const tour = !tourSeen();
  return (
    <div className="page overview">
      <div
        className={`ov-stage${demo ? " is-demo" : ""}`}
        key={scene.id}
        role="button"
        tabIndex={0}
        aria-label={t("다음 장면", "Next scene")}
        onPointerDown={(e) => (downX.current = e.clientX)}
        onPointerUp={onUp}
        onPointerCancel={() => (downX.current = null)}
        onKeyDown={(e) => e.key === "Enter" && show(at + 1)}
      >
        <span className="twinkles" aria-hidden="true">
          {Array.from({ length: demo ? 9 : 5 }, (_, k) => (
            <i key={k} />
          ))}
        </span>
        {scene.art}
        <span className="stage-tag">{scene.tag}</span>
        {demo && <em className="stage-note">{t("예시", "Example")}</em>}
      </div>
      <button className="ov-cap" onClick={() => go(scene.to)}>
        <Amount key={scene.id} scene={scene} loops={loops} />
        <IconChevronRight size={16} />
      </button>
      {scenes.length > 1 && (
        <div className="ov-dots">
          {scenes.map((x, k) => (
            <button key={x.id} className={k === at ? "on" : ""} aria-label={`${k + 1} / ${scenes.length}`} onClick={() => show(k)}>
              <span>{k === at && !still() && <i onAnimationEnd={() => show(at + 1)} />}</span>
            </button>
          ))}
        </div>
      )}
      <NightLink />
      {(tour || demo) && (
        <div className="ov-actions">
          {tour && (
            <button className="btn is-ghost" onClick={startTour}>
              {t("3분 둘러보기", "3-minute tour")}
            </button>
          )}
          {demo && (
            <button className="btn is-ghost" onClick={() => go("connect")}>
              {t("연결하기", "Connect")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
