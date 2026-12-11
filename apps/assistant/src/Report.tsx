import { useEffect, useRef, useState } from "react";
import { useApp } from "./app-context";
import { IconCheck, IconChevronRight, IconShare, IconShieldCheck } from "./icons";
import { getLang, locale, num, t, tx } from "./i18n";
import { DAY_NAMES, tradePnl, useJournal, weekStats, type WeekStats } from "./journal";
import { tradeName } from "./Journal";
import { DAY_MS } from "./model";
import { useStore } from "./store";
import { Sheet, SheetHead, Toggle } from "./ui";

const SLIDES = 5;
const signed = (n: number, d = 2) => `${n >= 0 ? "+" : "-"}$${num(Math.abs(n), d)}`;
const day = (ts: number) => new Date(ts).toLocaleDateString(locale(), { month: "long", day: "numeric" });
export const weekRange = (w: WeekStats) => `${day(w.start)} – ${day(w.end - DAY_MS)}`;

/** Requests the vault refused in the last seven days, and the money they asked for. */
function useVaultWeek() {
  const s = useStore();
  const since = s.now - 7 * DAY_MS;
  const blocked = s.activity.filter((a) => a.kind === "blocked" && a.at >= since);
  const kept = blocked.reduce((sum, a) => sum + (parseFloat((a.amount ?? "").replace(/[^0-9.]/g, "")) || 0), 0);
  return { blocked, kept };
}

function Bars({ w, labels = true }: { w: WeekStats; labels?: boolean }) {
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
  const { name, ask, go } = useApp();
  const w = weekStats(all);
  const vault = useVaultWeek();
  const [i, setI] = useState(0);
  const [share, setShare] = useState(false);

  useEffect(() => {
    if (share || i >= SLIDES - 1) return;
    const id = window.setTimeout(() => setI((x) => Math.min(SLIDES - 1, x + 1)), 6500);
    return () => window.clearTimeout(id);
  }, [i, share]);

  const bestDay = w.days.reduce((a, d, k) => (d.net > w.days[a].net ? k : a), 0);
  const worstDay = w.days.reduce((a, d, k) => (d.net < w.days[a].net ? k : a), 0);
  const rate = (b: { n: number; wins: number }) => (b.n ? Math.round((b.wins / b.n) * 100) : 0);
  const winDays = w.days.filter((d) => d.net > 0).length;

  const fixes = [
    { kind: "cooldown" as const, label: t("손실 뒤 30분 멈춤", "30-minute pause after a loss"), why: t(`손실 직후 재진입 ${w.revenge}번, 전부 손실`, `${w.revenge} revenge entries, all lost`), prompt: t("손실 나면 30분 동안 주문 막아줘", "Block orders for 30 minutes after a loss") },
    { kind: "night" as const, label: t("새벽 1시 이후 주문 막기", "No orders after 1 AM"), why: t("새벽 매매는 전부 손실", "Every late-night trade lost"), prompt: t("새벽 1시 이후에는 주문 막아줘", "Block orders after 1 AM") },
    { kind: "leverage" as const, label: t("레버리지 5배까지만", "Cap leverage at 5x"), why: t("10배 넘는 매매에서 가장 크게 잃음", "The biggest loss came above 10x"), prompt: t("레버리지 5배 넘으면 막아줘", "Block leverage above 5x") },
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
            <small>
              {t("주간 리포트", "Weekly report")} · {weekRange(w)}
            </small>
            <h2>{t(`${name}님의 한 주`, `${name}'s week`)}</h2>
            <b className="story-big">{signed(w.net)}</b>
            <div className="story-stats">
              <div>
                <b>{w.trades.length}</b>
                <span>{t("거래", "Trades")}</span>
              </div>
              <div>
                <b>{w.winRate}%</b>
                <span>{t("승률", "Win rate")}</span>
              </div>
              <div>
                <b>{winDays}</b>
                <span>{t("이긴 날", "Green days")}</span>
              </div>
            </div>
          </div>
        )}

        {i === 1 && (
          <div className="story-body" key="1">
            <small>{t("요일별로 보면", "Day by day")}</small>
            <h2>{t(`${tx(DAY_NAMES[bestDay])}요일이 가장 좋았어요`, `${tx(DAY_NAMES[bestDay])} was your best day`)}</h2>
            <Bars w={w} />
            <ul className="story-list">
              <li>
                <span>{t("가장 좋은 날", "Best day")}</span>
                <b className="up">
                  {tx(DAY_NAMES[bestDay])} {signed(w.days[bestDay].net)}
                </b>
              </li>
              <li>
                <span>{t("가장 아쉬운 날", "Worst day")}</span>
                <b className="down">
                  {tx(DAY_NAMES[worstDay])} {signed(w.days[worstDay].net)}
                </b>
              </li>
              {w.best && (
                <li>
                  <span>{t("최고의 매매", "Best trade")}</span>
                  <b>
                    {tradeName(w.best)} {signed(tradePnl(w.best))}
                  </b>
                </li>
              )}
            </ul>
          </div>
        )}

        {i === 2 && (
          <div className="story-body" key="2">
            <small>{t("이번 주의 발견", "This week's finding")}</small>
            <h2>{t("계획한 매매는 이겼어요", "The planned trades won")}</h2>
            <div className="story-versus">
              <div>
                <b>{rate(w.planned)}%</b>
                <span>{t(`계획대로 ${w.planned.n}번`, `${w.planned.n} planned`)}</span>
              </div>
              <i>vs</i>
              <div>
                <b>{rate(w.unplanned)}%</b>
                <span>{t(`계획 밖 ${w.unplanned.n}번`, `${w.unplanned.n} off-plan`)}</span>
              </div>
            </div>
            <p className="story-note">
              {t(
                `계획에 없던 매매 ${w.unplanned.n}번이 없었다면 ${signed(w.planned.net)}였어요. 실제보다 ${signed(-w.unplanned.net).replace("+", "")} 더 많아요.`,
                `Without the ${w.unplanned.n} off-plan trades you would be at ${signed(w.planned.net)}, ${signed(-w.unplanned.net).replace("+", "")} more than you kept.`,
              )}
            </p>
          </div>
        )}

        {i === 3 && (
          <div className="story-body" key="3">
            <IconShieldCheck size={36} />
            <small>{t("금고가 지킨 것", "What the vault kept")}</small>
            <h2>{vault.blocked.length ? t(`요청 ${vault.blocked.length}건을 막았어요`, `${vault.blocked.length} requests refused`) : t("막을 일이 없던 한 주였어요", "Nothing needed refusing")}</h2>
            <b className="story-big">${num(vault.kept)}</b>
            <ul className="story-list">
              {vault.blocked.slice(0, 3).map((a) => (
                <li key={a.id}>
                  <span>{tx(a.title)}</span>
                  <b className="mono">{a.code}</b>
                </li>
              ))}
              <li>
                <span>{t("지키고 있는 규칙", "Rules in force")}</span>
                <b>{t(`${s.rules.length}개`, `${s.rules.length}`)}</b>
              </li>
            </ul>
          </div>
        )}

        {i === 4 && (
          <div className="story-body" key="4">
            <small>{t("다음 주에는", "For next week")}</small>
            <h2>{t("의지 대신 규칙으로", "Rules instead of willpower")}</h2>
            <ul className="story-fixes">
              {fixes.map((f) => {
                const has = !!s.hasRule(f.kind);
                return (
                  <li key={f.kind}>
                    <button disabled={has} onClick={() => ask(f.prompt)}>
                      <span>
                        <b>{f.label}</b>
                        <small>{has ? t("이미 금고가 지키는 중", "Already enforced by the vault") : f.why}</small>
                      </span>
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
          <IconShare size={17} /> {t("공유 카드 만들기", "Make a share card")}
        </button>
      </div>

      {share && <ShareSheet w={w} name={name} blocked={vault.blocked.length} onClose={() => setShare(false)} />}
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

function draw(canvas: HTMLCanvasElement, w: WeekStats, name: string, blocked: number, hide: boolean) {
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
  c.fillText(`${ko ? "주간 리포트" : "Weekly report"} · ${weekRange(w)}`, 80, 262);
  c.globalAlpha = 1;
  c.font = font(700, 76);
  c.fillText(ko ? `${name}님의 한 주` : `${name}'s week`, 80, 352);

  c.font = font(700, 190);
  c.fillText(hide ? `${w.winRate}%` : signed(w.net), 74, 536);
  c.font = font(500, 38);
  c.globalAlpha = 0.66;
  c.fillText(hide ? (ko ? "승률" : "win rate") : ko ? "실현 손익" : "realized", 84, 654);
  c.globalAlpha = 1;

  // Panel
  c.fillStyle = "#ffffff";
  rounded(c, 60, 730, W - 120, 470, 56);
  c.fill();

  const rate = w.planned.n ? Math.round((w.planned.wins / w.planned.n) * 100) : 0;
  const stats: [string, string][] = [
    [String(w.trades.length), ko ? "거래" : "trades"],
    [hide ? `${rate}%` : `${w.winRate}%`, hide ? (ko ? "계획한 매매 승률" : "planned win rate") : ko ? "승률" : "win rate"],
    [String(blocked), ko ? "금고가 막은 요청" : "refused by vault"],
  ];
  stats.forEach(([value, label], k) => {
    const x = 110 + k * 310;
    c.fillStyle = ink;
    c.font = font(700, 76);
    c.fillText(value, x, 824);
    c.fillStyle = "#84868d";
    c.font = font(500, 30);
    c.fillText(label, x, 886);
  });

  // Day bars
  const max = Math.max(...w.days.map((d) => Math.abs(d.net)), 1);
  const mid = 1040;
  w.days.forEach((d, k) => {
    const x = 110 + k * 126;
    const h = Math.max(8, (Math.abs(d.net) / max) * 84);
    c.fillStyle = d.net === 0 ? "#ebebe8" : d.net > 0 ? "#0e9f4f" : "#e5484d";
    rounded(c, x, d.net >= 0 ? mid - h : mid, 76, d.net === 0 ? 8 : h, 12);
    c.fill();
    c.fillStyle = "#84868d";
    c.font = font(500, 28);
    c.textAlign = "center";
    c.fillText(tx(DAY_NAMES[k]), x + 38, 1160);
    c.textAlign = "left";
  });

  c.fillStyle = ink;
  c.font = font(600, 34);
  c.fillText(ko ? "내가 말로 정한 규칙, 체인이 지켜요" : "Rules I said out loud, kept by the chain", 80, 1272);
}

function ShareSheet({ w, name, blocked, onClose }: { w: WeekStats; name: string; blocked: number; onClose: () => void }) {
  const { toast } = useApp();
  const ref = useRef<HTMLCanvasElement>(null);
  const [hide, setHide] = useState(false);

  useEffect(() => {
    const paint = () => ref.current && draw(ref.current, w, name, blocked, hide);
    paint();
    // Paint again once the web font is ready, so the first frame is not a fallback face.
    document.fonts?.ready.then(paint).catch(() => {});
  }, [w, name, blocked, hide]);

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
          <small>{t("달러 대신 승률만 보여줘요", "Shows win rates instead of dollars")}</small>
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
