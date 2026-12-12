import { useEffect, useRef, useState } from "react";
import { useApp } from "./app-context";
import { IconCheck, IconChevronRight, IconShare, IconShieldCheck } from "./icons";
import { getLang, locale, num, t, tx } from "./i18n";
import { DAY_NAMES, useJournal, weekStats, type WeekStats } from "./journal";
import { DAY_MS } from "./model";
import { useStore } from "./store";
import { Sheet, SheetHead, Toggle } from "./ui";

const SLIDES = 5;
const signed = (n: number, d = 2) => `${n >= 0 ? "+" : "-"}$${num(Math.abs(n), d)}`;
const day = (ts: number) => new Date(ts).toLocaleDateString(locale(), { month: "short", day: "numeric" });
export const weekRange = (w: WeekStats) => `${day(w.start)} – ${day(w.end - DAY_MS)}`;

/** Requests the vault refused in the last seven days, and the money they asked for. */
function useVaultWeek() {
  const s = useStore();
  const since = s.now - 7 * DAY_MS;
  const blocked = s.activity.filter((a) => a.kind === "blocked" && a.at >= since);
  const kept = blocked.reduce((sum, a) => sum + (parseFloat((a.amount ?? "").replace(/[^0-9.]/g, "")) || 0), 0);
  return { blocked, kept };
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
    { kind: "cooldown" as const, label: t("손실 뒤 30분 멈춤", "30-minute pause after a loss"), prompt: t("손실 나면 30분 동안 주문 막아줘", "Block orders for 30 minutes after a loss") },
    { kind: "night" as const, label: t("새벽 1시 이후 주문 막기", "No orders after 1 AM"), prompt: t("새벽 1시 이후에는 주문 막아줘", "Block orders after 1 AM") },
    { kind: "leverage" as const, label: t("레버리지 5배까지만", "Cap leverage at 5x"), prompt: t("레버리지 5배 넘으면 막아줘", "Block leverage above 5x") },
  ];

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
          </div>
        )}

        {i === 1 && (
          <div className="story-body" key="1">
            <h2>{t("요일별 손익", "By day")}</h2>
            <Bars w={w} />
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
                  <span>{label}</span>
                  <b>{v}%</b>
                  <i>
                    <em style={{ width: `${v}%` }} />
                  </i>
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
