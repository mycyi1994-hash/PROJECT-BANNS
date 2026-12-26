import { useEffect, useRef, useState } from "react";
import { useApp } from "./app-context";
import { IconChevronRight } from "./icons";
import { getLang, locale, num, t, tx } from "./i18n";
import { DAY_NAMES, useJournal, weekStats, type WeekStats } from "./journal";
import { DAY_MS } from "./model";
import { useStore } from "./store";
import { Empty, Sheet, SheetHead, Toggle } from "./ui";

const signed = (n: number, d = 2) => `${n >= 0 ? "+" : "-"}$${num(Math.abs(n), d)}`;
const day = (ts: number) => new Date(ts).toLocaleDateString(locale(), { month: "short", day: "numeric" });
export const weekRange = (w: WeekStats) => `${day(w.start)} – ${day(w.end - DAY_MS)}`;

/** Requests the vault refused in the last seven days, and the money they asked for. */
function useVaultWeek() {
  const s = useStore();
  const since = s.now - 7 * DAY_MS;
  const blocked = s.activity.filter((a) => a.kind === "blocked" && a.at >= since);
  const kept = blocked.reduce((sum, a) => sum + (parseFloat((a.amount ?? "").replace(/[^0-9.]/g, "")) || 0), 0);
  return { n: blocked.length, kept };
}

export function Bars({ w, labels = true }: { w: WeekStats; labels?: boolean }) {
  const max = Math.max(...w.days.map((d) => Math.abs(d.net)), 1);
  return (
    <div className="daybars" aria-hidden="true">
      {w.days.map((d, i) => (
        <div key={i}>
          <div className="daybar">
            <i className={d.net >= 0 ? "is-up" : "is-down"} style={{ height: `${(Math.abs(d.net) / max) * 50}%`, [d.net >= 0 ? "bottom" : "top"]: "50%" }} />
          </div>
          {labels && <span>{tx(DAY_NAMES[i])}</span>}
        </div>
      ))}
    </div>
  );
}

export function Report() {
  const all = useJournal();
  const s = useStore();
  const { ask } = useApp();
  const w = weekStats(all);
  const vault = useVaultWeek();
  const [share, setShare] = useState(false);
  const rate = (b: { n: number; wins: number }) => (b.n ? Math.round((b.wins / b.n) * 100) : 0);
  const fixes = [
    { kind: "cooldown" as const, label: t("손실 뒤 30분 멈춤", "30-minute pause after a loss"), prompt: t("손실 나면 30분 동안 주문 막아줘", "Block orders for 30 minutes after a loss") },
    { kind: "night" as const, label: t("새벽 1시 이후 주문 막기", "No orders after 1 AM"), prompt: t("새벽 1시 이후에는 주문 막아줘", "Block orders after 1 AM") },
    { kind: "leverage" as const, label: t("레버리지 5배까지만", "Cap leverage at 5x"), prompt: t("레버리지 5배 넘으면 막아줘", "Block leverage above 5x") },
  ].filter((f) => !s.hasRule(f.kind));

  if (!w.trades.length) {
    return (
      <div className="page">
        <Empty title={t("지난주 매매 없음", "No trades last week")} />
      </div>
    );
  }

  return (
    <div className="page">
      <p className="muted">{weekRange(w)}</p>
      <b className={`hero-num ${w.net >= 0 ? "up" : "down"}`}>{signed(w.net)}</b>
      <Bars w={w} />
      <dl className="kv">
        <div>
          <dt>{t("계획대로 한 매매 승률", "Win rate, planned")}</dt>
          <dd>{rate(w.planned)}%</dd>
        </div>
        <div>
          <dt>{t("계획 밖 매매 승률", "Win rate, off-plan")}</dt>
          <dd>{rate(w.unplanned)}%</dd>
        </div>
        <div>
          <dt>{t("금고가 막은 요청", "Requests refused")}</dt>
          <dd>
            {t(`${vault.n}건`, `${vault.n}`)} · ${num(vault.kept)}
          </dd>
        </div>
      </dl>

      {fixes.length > 0 && (
        <section className="section">
          <h2 className="section-title">{t("추천 규칙", "Suggested rules")}</h2>
          <ul className="rows">
            {fixes.map((f) => (
              <li key={f.kind}>
                <button className="row" onClick={() => ask(f.prompt)}>
                  <b className="row-text">{f.label}</b>
                  <IconChevronRight size={17} className="muted" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <button className="btn is-ghost wide report-share" onClick={() => setShare(true)}>
        {t("공유", "Share")}
      </button>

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
          {t("공유", "Share")}
        </button>
      </div>
    </Sheet>
  );
}
