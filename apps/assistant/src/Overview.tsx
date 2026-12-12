import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useApp, type View } from "./app-context";
import { Character } from "./Character";
import { IconBolt, IconChevronRight } from "./icons";
import { num, t, tx, usd } from "./i18n";
import { useJournal, weekStats } from "./journal";
import { tokenLogos, type LogoId } from "./logos";
import { pnl, type TokenId } from "./model";
import { useStore } from "./store";
import { Gem, Logo, TokenIcon } from "./ui";

const GOLD = "#f3ba2f";
const signed = (n: number, d = 2) => `${n >= 0 ? "+" : "-"}$${num(Math.abs(n), d)}`;
const still = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

type Scene = {
  id: string;
  tag: ReactNode;
  /** The headline number. Example scenes grow it once per loop. */
  value: (loops: number) => string;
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
  return (
    <div className={`shuttle${p.fast ? " is-fast" : ""}`}>
      <i className="track" />
      <i className="ground" />
      <div className="node is-l">
        {p.left}
        {p.gain && p.tone !== "down" && <Burst n={p.fast ? 10 : 6} />}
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
    return () => a.cancel();
  }, [line]);
  const d = line.map((q, i) => `${i ? "L" : "M"}${q.x.toFixed(1)} ${q.y.toFixed(1)}`).join("");
  const last = line[line.length - 1];
  return (
    <div className={`ride is-${tone}`}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <path className="ride-area" d={`${d}L${last.x} 100L${line[0].x} 100Z`} />
        <path className="ride-line" d={d} />
      </svg>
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
    <div className="guard">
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
      <i className="shot" />
      <i className="ring" />
      <div className="runner">
        <Character color={GOLD} size={112} />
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
      value: () => signed(w.net),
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
          out={coin("USDC")}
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
      value: () => signed(v),
      tone: v >= 0 ? "up" : "down",
      to: "portfolio",
      art: <Ride points={s.market[p.symbol].points} tone={v >= 0 ? "up" : "down"} />,
    });
  }

  const swap = s.activity.find((a) => a.kind === "approved" && /→/.test(tx(a.title)));
  const pair = swap && /([A-Z]{3,4})[^→]*→[^A-Z]*([A-Z]{3,4})/.exec(tx(swap.title));
  if (swap && pair && isToken(pair[1]) && isToken(pair[2])) {
    list.push({
      id: swap.id,
      tag: t("스왑", "Swap"),
      value: () => swap.amount ?? "",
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
      value: () => usd(kept, 0),
      to: "activity",
      art: <Guard />,
    });
  }
  return s.venues.some((v) => v.connected) ? list : [];
}

/** Shown until something is connected: what the screen looks like once money moves. */
function exampleScenes(): Scene[] {
  const climb = Array.from({ length: 32 }, (_, i) => 20 + i * 2.2 + Math.sin(i * 0.9) * 7);
  return [
    {
      id: "x-arb",
      tag: t("차익거래", "Arbitrage"),
      value: (n) => signed(4.4 + n * 2.2),
      tone: "up",
      to: "connect",
      every: 2300,
      art: (
        <Shuttle
          fast
          left={
            <Tile sub="$692.1">
              <Logo id={"binance" as LogoId} size={52} />
            </Tile>
          }
          right={
            <Tile sub="$694.3">
              <Logo id={"pancake" as LogoId} size={52} />
            </Tile>
          }
          out={coin("BNB")}
          back={coin("USDC")}
          gain="+$2.20"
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
      value: (n) => signed(128.4 + n * 6.35),
      tone: "up",
      to: "connect",
      every: 700,
      art: <Ride points={climb} tone="up" />,
    },
    {
      id: "x-guard",
      tag: t("금고가 막음", "Vault blocked"),
      value: (n) => usd(300 + n * 300, 0),
      to: "connect",
      every: 3000,
      art: <Guard />,
    },
  ];
}

export function Overview() {
  const { go } = useApp();
  const real = useRealScenes();
  const demo = real.length === 0;
  const scenes = demo ? exampleScenes() : real;
  const [i, setI] = useState(0);
  const [loops, setLoops] = useState(0);
  const scene = scenes[i % scenes.length];
  const next = () => {
    setI((x) => (x + 1) % scenes.length);
    setLoops(0);
  };

  useEffect(() => {
    if (!scene.every || still()) return;
    const id = window.setInterval(() => setLoops((n) => n + 1), scene.every);
    return () => window.clearInterval(id);
  }, [scene.id, scene.every]);

  return (
    <div className="page overview">
      <div
        className={`stage${demo ? " is-demo" : ""}`}
        key={scene.id}
        role="button"
        tabIndex={0}
        aria-label={t("다음 장면", "Next scene")}
        onClick={next}
        onKeyDown={(e) => e.key === "Enter" && next()}
      >
        {demo && (
          <span className="twinkles" aria-hidden="true">
            {Array.from({ length: 9 }, (_, k) => (
              <i key={k} />
            ))}
          </span>
        )}
        {scene.art}
        <span className="stage-tag">{scene.tag}</span>
        {demo && <em className="stage-note">{t("예시", "Example")}</em>}
      </div>
      <button className="ov-cap" onClick={() => go(scene.to)}>
        <b className={`hero-num ${scene.tone ?? ""}`}>{scene.value(loops)}</b>
        <IconChevronRight size={16} />
      </button>
      {scenes.length > 1 && (
        <div className="ov-dots">
          {scenes.map((x, k) => (
            <button
              key={x.id}
              className={k === i % scenes.length ? "on" : ""}
              aria-label={`${k + 1} / ${scenes.length}`}
              onClick={() => {
                setI(k);
                setLoops(0);
              }}
            >
              {k === i % scenes.length && !still() && <i onAnimationEnd={next} />}
            </button>
          ))}
        </div>
      )}
      {demo && (
        <button className="btn is-yellow" onClick={() => go("connect")}>
          {t("연결하기", "Connect")}
        </button>
      )}
    </div>
  );
}
