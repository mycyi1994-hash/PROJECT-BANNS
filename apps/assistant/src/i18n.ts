import { useSyncExternalStore } from "react";

export type Lang = "ko" | "en";
/** A phrase in both languages: [Korean, English]. */
export type Bi = readonly [string, string];
export type Text = string | Bi;

const KEY = "banns.lang.v1";

function initial(): Lang {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "ko" || saved === "en") return saved;
  } catch {
    /* storage unavailable */
  }
  if (typeof navigator === "undefined") return "en";
  return guess(navigator.languages ?? [navigator.language], Intl.DateTimeFormat().resolvedOptions().timeZone);
}

/** Many people in Korea keep their computer in English: Korean anywhere in their list, or Korean time, is enough. */
export function guess(languages: readonly string[], zone?: string): Lang {
  return zone === "Asia/Seoul" || languages.some((x) => x?.toLowerCase().startsWith("ko")) ? "ko" : "en";
}

let lang: Lang = initial();
const subs = new Set<() => void>();

if (typeof document !== "undefined") document.documentElement.lang = lang;

export const getLang = () => lang;

export function setLang(next: Lang) {
  if (next === lang) return;
  lang = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* keep in memory */
  }
  if (typeof document !== "undefined") document.documentElement.lang = next;
  subs.forEach((f) => f());
}

/** Subscribe a component to language changes. The root calls this so the whole tree re-renders. */
export function useLang(): Lang {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    getLang,
    getLang,
  );
}

/** Pick the phrase for the current language. Call at render time, never at module scope. */
export const t = (ko: string, en: string) => (lang === "ko" ? ko : en);

/** Resolve stored text that may be bilingual. */
export const tx = (x: Text) => (typeof x === "string" ? x : x[lang === "ko" ? 0 : 1]);

export const locale = () => (lang === "ko" ? "ko-KR" : "en-US");

/** "1,234.5" with sensible digits for money. */
export function num(n: number, digits = 0) {
  return n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
export const usd = (n: number, digits?: number) => {
  const d = digits ?? (Math.abs(n) >= 1000 ? 0 : Math.abs(n) >= 1 ? 2 : 4);
  return `${n < 0 ? "-" : ""}$${num(Math.abs(n), d)}`;
};
export const pct = (n: number, digits = 1) => `${n > 0 ? "+" : ""}${n.toFixed(digits)}%`;

/** "2분 전" / "2m ago" from a timestamp. */
export function ago(ts: number, now = Date.now()) {
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 45) return t("방금", "just now");
  const m = Math.round(s / 60);
  if (m < 60) return t(`${m}분 전`, `${m}m ago`);
  const h = Math.round(m / 60);
  if (h < 24) return t(`${h}시간 전`, `${h}h ago`);
  const d = Math.round(h / 24);
  if (d < 7) return t(`${d}일 전`, `${d}d ago`);
  return new Date(ts).toLocaleDateString(locale(), { month: "short", day: "numeric" });
}

export function clock(ts: number) {
  return new Date(ts).toLocaleTimeString(locale(), { hour: "numeric", minute: "2-digit" });
}

/** "28:14" countdown. */
export function mmss(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
}

/** "23시간 59분" for long waits, the mm:ss countdown for short ones. */
export function wait(ms: number) {
  const m = Math.ceil(Math.max(0, ms) / 60_000);
  if (m < 60) return mmss(ms);
  const h = Math.floor(m / 60);
  const r = m % 60;
  return t(r ? `${h}시간 ${r}분` : `${h}시간`, r ? `${h} h ${r} min` : `${h} h`);
}
