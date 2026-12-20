import { Character } from "./Character";
import { IconWave, IconMoon, IconGlobe } from "./icons";
import { getLang, setLang, t } from "./i18n";

export type Profile = {
  name: string;
  email: string;
  experience: "" | "new" | "mid" | "pro";
  assets: string[];
  risk: "" | "sell" | "hold" | "buy";
  /** 24 h clock, e.g. "08:00". */
  briefing: string;
  dailyLimit: number;
  notify?: { briefing: boolean; risk: boolean; blocked: boolean; weekly: boolean };
  voiceReply?: boolean;
};

export const DEFAULT: Profile = { name: "", email: "", experience: "", assets: [], risk: "", briefing: "08:00", dailyLimit: 500 };

/** "08:00" → "오전 8:00" / "8:00 AM". */
export function timeLabel(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  const d = new Date(2026, 0, 1, h || 0, m || 0);
  return d.toLocaleTimeString(getLang() === "ko" ? "ko-KR" : "en-US", { hour: "numeric", minute: "2-digit" });
}

export const ASSET_OPTIONS: [string, string, string][] = [
  ["spot", "코인 현물", "Crypto spot"],
  ["perp", "선물·레버리지", "Perps & leverage"],
  ["us", "미국 주식", "US stocks"],
  ["kr", "국내 주식", "Korean stocks"],
  ["etf", "ETF", "ETFs"],
  ["bond", "예금·채권", "Savings & bonds"],
];


export function Onboarding({ onTalk, onWatch }: { onTalk: () => void; onWatch: () => void }) {
  return <main className="intro-page">
    <section className="intro-art">
      <div className="night-art"><IconMoon size={44}/><Character color="#9188ff" size={190} listening /></div>
      <strong>Banns</strong>
    </section>
    <section className="intro-copy">
      <button className="intro-lang" onClick={() => setLang(getLang() === "ko" ? "en" : "ko")}><IconGlobe size={18}/>{t("English", "한국어")}</button>
      <span className="eyebrow">{t("선물 트레이더를 위한 AI 비서", "AI for futures traders")}</span>
      <h1>{t("가격이 그대로여도", "Same price.")}<br/>{t("위험은 달라져요.", "Different risk.")}</h1>
      <p>{t("청산가가 가까워지면 반스가 전화로 알려드려요. 무엇이 달라졌는지 묻고 지금 거리를 다시 확인해 보세요.", "Banns calls when liquidation gets close. Ask what changed and check the gap again while you talk.")}</p>
      <button className="btn wide is-yellow" onClick={onWatch}><IconWave />{t("가입 없이 모의 전화 받기", "Try a call without signing up")}</button>
      <button className="btn wide is-soft" onClick={onTalk}>{t("매매 고민 얘기하기", "Talk through a trade")}</button>
      <small>{t("가상 계좌 체험 · 실제 전화와 주문은 없어요", "Simulated account · No real calls or orders")}</small>
    </section>
  </main>;
}
