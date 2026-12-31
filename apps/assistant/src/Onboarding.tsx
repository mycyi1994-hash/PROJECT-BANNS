import { getLang } from "./i18n";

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
