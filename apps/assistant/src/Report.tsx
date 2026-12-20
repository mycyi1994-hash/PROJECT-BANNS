import { useEffect, useRef, useState } from "react";
import { useApp } from "./app-context";
import { IconCheck, IconChevronRight, IconClock, IconMoon, IconShare, IconShieldCheck, IconShieldX, IconTrend } from "./icons";
import { getLang, locale, num, t, tx } from "./i18n";
import { DAY_NAMES, tradePnl, useJournal, weekStats, type WeekStats } from "./journal";
import { DAY_MS } from "./model";
import { useStore } from "./store";
import { Empty, Sheet, SheetHead, Toggle } from "./ui";

const SLIDES = 5;
const signed = (n: number, d = 2) => `${n >= 0 ? "+" : "-"}$${num(Math.abs(n), d)}`;
const day = (ts: number) => new Date(ts).toLocaleDateString(locale(), { month: "short", day: "numeric" });
export const weekRange = (w: WeekStats) => `${day(w.start)} – ${day(w.end - DAY_MS)}`;

/** Requests the vault refused in the last seven days, and the money they asked for. */
function useVaultWeek() {
  const s = useStore();
  const since = s.now - 7 * DAY_MS;
  const blocked = s.activity.filter((a) => a.kind === "blocked" && a.at >= since);
  const size = (a: { amount?: string }) => parseFloat((a.amount ?? "").replace(/[^0-9.]/g, "")) || 0;
  const kept = blocked.reduce((sum, a) => sum + size(a), 0);
  // The largest few, each with its share of the total, for the stacked picture.
  const top = [...blocked].sort((a, b) => size(b) - size(a)).slice(0, 4).map((a) => ({ ...a, size: size(a) }));
  return { blocked, kept, top };
}

export function Bars({ w, labels = true, peaks = false }: { w: WeekStats; labels?: boolean; peaks?: boolean }) {
  const nets = w.days.map((d) => d.net);
  const max = Math.max(...nets.map(Math.abs), 1);
  const best = Math.max(...nets);
  const worst = Math.min(...nets);
  return (
    <div className="daybars" aria-hidden="true">
      {w.days.map((d, i) => {
        const h = (Math.abs(d.net) / max) * (peaks ? 44 : 50);
        const side = d.net >= 0 ? "bottom" : "top";
        return (
        <div key={i}>
          <div className="daybar">
            <i className={d.net >= 0 ? "is-up" : "is-down"} style={{ height: `${h}%`, [side]: "50%" }} />
            {peaks && d.net !== 0 && (d.net === best || d.net === worst) && <em style={{ [side]: `calc(${50 + h}% + 6px)` }}>{signed(d.net, 0)}</em>}
          </div>
          {labels && <span>{tx(DAY_NAMES[i])}</span>}
        </div>
        );
      })}
    </div>
  );
}

/** The week's running total, trade by trade, drawn to fill whatever room it is given. */
function Curve({ w }: { w: WeekStats }) {
  const trades = [...w.trades].sort((a, b) => a.closedAt - b.closedAt);
  const steps = trades.reduce<number[]>((acc, x) => [...acc, acc[acc.length - 1] + tradePnl(x)], [0]);
  const lo = Math.min(...steps);
  const hi = Math.max(...steps);
  const span = hi - lo || 1;
  const x = (i: number) => (i / Math.max(1, steps.length - 1)) * 93;
  const y = (v: number) => 92 - ((v - lo) / span) * 84;
  const line = steps.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(2)} ${y(v).toFixed(2)}`).join(" ");
  return (
    <figure className="curve-figure">
    <figcaption>{weekRange(w)} · {t("누적 손익", "Cumulative P&L")} (USD)</figcaption>
    <div className="story-curve" aria-hidden="true">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none">
        <path className="curve-area" d={`${line} L100 ${y(steps[steps.length - 1]).toFixed(2)} L100 100 L0 100 Z`} />
        <path className="curve-zero" d={`M0 ${y(0).toFixed(2)} L100 ${y(0).toFixed(2)}`} />
        <path className="curve-line" d={line} />
      </svg>
      <i style={{ top: `${y(steps[steps.length - 1])}%` }} />
    </div>
    <figcaption>
      {t("시작", "Start")} {signed(0)} · {t("최저", "Low")} {day(trades[steps.indexOf(lo) - 1]?.closedAt ?? w.start)} {signed(lo)}
      <br/>{t("최고", "High")} {signed(hi)} · {t("마감", "End")} {signed(steps[steps.length - 1])}
    </figcaption>
    </figure>
  );
}

export function Report() {
  const all = useJournal();
  const s = useStore();
  const { ask, go } = useApp();
  const w = weekStats(all);
  const vault = useVaultWeek();
  const [i, setI] = useState(0);
  const [share, setShare] = useState(false);

  useEffect(() => {
    if (share || i >= SLIDES - 1) return;
    const id = window.setTimeout(() => setI((x) => Math.min(SLIDES - 1, x + 1)), 6500);
    return () => window.clearTimeout(id);
  }, [i, share]);

  const rate = (b: { n: number; wins: number }) => (b.n ? Math.round((b.wins / b.n) * 100) : 0);

  const fixes = [
    { kind: "cooldown" as const, icon: <IconClock size={22} />, label: t("손실 뒤 30분 멈춤", "30-minute pause after a loss"), prompt: t("손실 나면 30분 동안 주문 막아줘", "Block orders for 30 minutes after a loss") },
    { kind: "night" as const, icon: <IconMoon size={22} />, label: t("새벽 1시 이후 주문 막기", "No orders after 1 AM"), prompt: t("새벽 1시 이후에는 주문 막아줘", "Block orders after 1 AM") },
    { kind: "leverage" as const, icon: <IconTrend size={22} />, label: t("레버리지 5배까지만", "Cap leverage at 5x"), prompt: t("레버리지 5배 넘으면 막아줘", "Block leverage above 5x") },
  ];

  if (!w.trades.length) {
    return (
      <div className="page">
        <Empty title={t("지난주 매매 없음", "No trades last week")} />
      </div>
    );
  }

  return (
    <div className="page report-page">
      <div className={`story is-${i}`}>
        <div className="story-bars" aria-hidden="true">
          {Array.from({ length: SLIDES }, (_, k) => (
            <i key={k} className={k < i ? "is-done" : k === i ? "is-now" : ""}>
              <b key={`${k}-${i}`} />
            </i>
          ))}
        </div>
        <button className="story-prev" aria-label={t("이전", "Previous")} onClick={() => setI(Math.max(0, i - 1))} />
        <button className="story-next" aria-label={t("다음", "Next")} onClick={() => setI(Math.min(SLIDES - 1, i + 1))} />

        {i === 0 && (
          <div className="story-body" key="0">
            <i className="story-mark" aria-hidden="true" />
            <h2>{weekRange(w)}</h2>
            <b className="story-big">{signed(w.net)}</b>
            <Curve w={w} />
          </div>
        )}

        {i === 1 && (
          <div className="story-body" key="1">
            <h2>{t("요일별 손익", "By day")}</h2>
            <Bars w={w} peaks />
          </div>
        )}

        {i === 2 && (
          <div className="story-body" key="2">
            <h2>{t("승률", "Win rate")}</h2>
            <ul className="story-rate">
              {[
                [t("계획대로", "Planned"), rate(w.planned)] as const,
                [t("계획 밖", "Off-plan"), rate(w.unplanned)] as const,
              ].map(([label, v]) => (
                <li key={label}>
                  <b>{v}%</b>
                  <i>
                    <em style={{ height: `${v}%` }} />
                  </i>
                  <span>{label}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {i === 3 && (
          <div className="story-body" key="3">
            <IconShieldCheck size={36} />
            <h2>{t(`금고가 막은 요청 ${vault.blocked.length}건`, `${vault.blocked.length} requests refused`)}</h2>
            <b className="story-big">${num(vault.kept)}</b>
            <ul className="story-held">
              {vault.top.map((a, k) => (
                <li key={k} style={{ flexGrow: Math.max(1, a.size) }}>
                  <IconShieldX size={18} />
                  <span>{tx(a.title)}</span>
                  {a.amount && <b>{a.amount}</b>}
                </li>
              ))}
            </ul>
          </div>
        )}

        {i === 4 && (
          <div className="story-body" key="4">
            <h2>{t("추천 규칙", "Suggested rules")}</h2>
            <ul className="story-fixes">
              {fixes.map((f) => {
                const has = !!s.hasRule(f.kind);
                return (
                  <li key={f.kind}>
                    <button disabled={has} onClick={() => ask(f.prompt)}>
                      <span className="fix-icon">{f.icon}</span>
                      <b>{f.label}</b>
                      {has ? <IconCheck size={18} /> : <IconChevronRight size={18} />}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>

      <div className="report-actions">
        <button className="btn is-ghost" onClick={() => go("journal")}>
          {t("매매 일지", "Journal")}
        </button>
        <button className="btn is-yellow" onClick={() => setShare(true)}>
          <IconShare size={17} /> {t("공유 카드", "Share card")}
        </button>
      </div>

      {share && <ShareSheet w={w} onClose={() => setShare(false)} />}
    </div>
  );
}

/* ------------------------------ share card ------------------------------ */

const W = 1080;
const H = 1350;

function rounded(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

function draw(canvas: HTMLCanvasElement, w: WeekStats, hide: boolean) {
  const c = canvas.getContext("2d");
  if (!c) return;
  const ko = getLang() === "ko";
  const font = (weight: number, size: number) => `${weight} ${size}px Pretendard, -apple-system, "Apple SD Gothic Neo", "Segoe UI", sans-serif`;
  const ink = "#181a20";

  c.fillStyle = "#fcd535";
  c.fillRect(0, 0, W, H);

  // Mark
  c.save();
  c.translate(118, 132);
  c.rotate(Math.PI / 4);
  c.fillStyle = ink;
  rounded(c, -26, -26, 52, 52, 12);
  c.fill();
  c.restore();
  c.fillStyle = ink;
  c.font = font(700, 44);
  c.textBaseline = "middle";
  c.fillText("Banns", 172, 134);

  c.font = font(500, 36);
  c.globalAlpha = 0.66;
  c.fillText(`${hide ? (ko ? "승률" : "Win rate") : ko ? "실현 손익" : "Realized"} · ${weekRange(w)}`, 80, 262);
  c.globalAlpha = 1;
  c.font = font(700, 190);
  c.fillText(hide ? `${w.winRate}%` : signed(w.net), 74, 470);

  // Panel
  c.fillStyle = "#ffffff";
  rounded(c, 60, 820, W - 120, 380, 56);
  c.fill();

  // Day bars
  const max = Math.max(...w.days.map((d) => Math.abs(d.net)), 1);
  const mid = 1010;
  w.days.forEach((d, k) => {
    const x = 110 + k * 126;
    const h = Math.max(8, (Math.abs(d.net) / max) * 120);
    c.fillStyle = d.net === 0 ? "#ebebe8" : d.net > 0 ? "#0e9f4f" : "#e5484d";
    rounded(c, x, d.net >= 0 ? mid - h : mid, 76, d.net === 0 ? 8 : h, 12);
    c.fill();
    c.fillStyle = "#84868d";
    c.font = font(500, 28);
    c.textAlign = "center";
    c.fillText(tx(DAY_NAMES[k]), x + 38, 1166);
    c.textAlign = "left";
  });
}

function ShareSheet({ w, onClose }: { w: WeekStats; onClose: () => void }) {
  const { toast } = useApp();
  const ref = useRef<HTMLCanvasElement>(null);
  const [hide, setHide] = useState(false);

  useEffect(() => {
    const paint = () => ref.current && draw(ref.current, w, hide);
    paint();
    // Paint again once the web font is ready, so the first frame is not a fallback face.
    document.fonts?.ready.then(paint).catch(() => {});
  }, [w, hide]);

  const file = () =>
    new Promise<File | null>((resolve) => {
      if (!ref.current) return resolve(null);
      ref.current.toBlob((b) => resolve(b ? new File([b], "banns-week.png", { type: "image/png" }) : null), "image/png");
    });

  const save = async () => {
    const f = await file();
    if (!f) return;
    const url = URL.createObjectURL(f);
    const a = document.createElement("a");
    a.href = url;
    a.download = f.name;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast(t("이미지를 저장했어요", "Image saved"));
  };

  const send = async () => {
    const f = await file();
    if (!f) return;
    try {
      if (navigator.canShare?.({ files: [f] })) {
        await navigator.share({ files: [f], title: "Banns" });
        return;
      }
    } catch {
      return; // the share sheet was dismissed
    }
    void save();
  };

  return (
    <Sheet label={t("공유 카드", "Share card")} onClose={onClose} tall>
      <SheetHead title={t("공유 카드", "Share card")} onClose={onClose} />
      <canvas ref={ref} width={W} height={H} className="share-canvas" aria-label={t("주간 리포트 이미지", "Weekly report image")} />
      <div className="share-opt">
        <span>
          <b>{t("금액 숨기기", "Hide amounts")}</b>
        </span>
        <Toggle on={hide} onChange={() => setHide((h) => !h)} label={t("금액 숨기기", "Hide amounts")} />
      </div>
      <div className="sheet-actions">
        <button className="btn is-ghost" onClick={() => void save()}>
          {t("이미지 저장", "Save image")}
        </button>
        <button className="btn is-yellow" onClick={() => void send()}>
          <IconShare size={17} /> {t("공유", "Share")}
        </button>
      </div>
    </Sheet>
  );
}
