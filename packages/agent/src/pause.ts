import { talk } from "./talk";
import type { ClosedTrade } from "./habits";

/**
 * When Banns steps in front of an order. Fixed rules over the user's own trades and words, never the model:
 * it has to be instant, and it has to be able to say exactly why. It never judges the trade itself, and the
 * decision stays with the user. A calm order goes straight through.
 */
export type Reason = "loss" | "words" | "burst" | "size";
export type Line = { ko: string; en: string };
export type Pause = { reason: Reason; title: Line; line?: Line };
export type Intent = { notional: number; words: string };

const MIN = 60_000;
/** The same half hour the habit report uses. */
export const RAW = 30 * MIN;
const COUNT = ["", "한", "두", "세", "네", "다섯", "여섯", "일곱", "여덟", "아홉", "열"];
const times = (n: number) => (COUNT[n] ?? n) + " 번";
const CHASE =
  /놓치|놓칠|지금 ?안 ?(?:사|타|들어가)|늦기 ?전|급등|날아가|\b(?:miss(?:ing)? (?:it|out|the)|fomo|before it runs|catch up)\b/i;
const clip = (x: string, n = 22) => (x.length > n ? x.slice(0, n - 1).trimEnd() + "…" : x);
const notional = (x: ClosedTrade) => x.entry * x.size;

/** Earlier trades opened within half an hour of a losing one, and how they went. Said only when it was mostly bad. */
function before(trades: ClosedTrade[]): Line | undefined {
  const raw = trades.filter((x) =>
    trades.some((p) => p !== x && p.pnl < 0 && p.closedAt <= x.openedAt && x.openedAt - p.closedAt <= RAW),
  );
  const lost = raw.filter((x) => x.pnl < 0).length;
  if (raw.length < 2 || lost * 2 < raw.length) return;
  return lost === raw.length
    ? {
        ko: `이럴 때 들어간 ${times(lost)}, 모두 잃었어요`,
        en: `You went in like this ${lost} times and lost every one`,
      }
    : {
        ko: `이럴 때 들어간 ${times(raw.length)} 중 ${times(lost)} 잃었어요`,
        en: `You went in like this ${raw.length} times and lost ${lost}`,
      };
}

export function pause(o: Intent, trades: ClosedTrade[], now: number): Pause | undefined {
  const done = [...trades].sort((a, b) => b.closedAt - a.closedAt);
  const last = done[0];
  if (last && last.pnl < 0 && now - last.closedAt <= RAW) {
    const m = Math.max(0, Math.floor((now - last.closedAt) / MIN));
    return {
      reason: "loss",
      title: m
        ? { ko: `손절한 지 ${m}분 됐어요.`, en: `You closed a loss ${m} min ago.` }
        : { ko: "방금 손절했어요.", en: "You just closed a loss." },
      line: before(trades),
    };
  }
  const words = o.words.trim();
  if (words && (CHASE.test(words) || talk(words).heated))
    return {
      reason: "words",
      title: { ko: `“${clip(words)}”\n이렇게 쓰셨어요.`, en: `“${clip(words, 34)}”\nThat is what you wrote.` },
      line: { ko: "차트보다 마음이 먼저 간 것 같아요", en: "That sounds like nerves, not the chart" },
    };
  const hour = done.filter((x) => now - x.openedAt <= 60 * MIN).length;
  if (hour >= 4)
    return {
      reason: "burst",
      title: { ko: `한 시간에 ${times(hour + 1)}째예요.`, en: `That makes ${hour + 1} in an hour.` },
    };
  if (done.length >= 3 && last.pnl < 0 && now - last.closedAt <= 24 * 60 * MIN) {
    const sizes = done.map(notional).sort((a, b) => a - b);
    const ratio = Math.floor(o.notional / sizes[sizes.length >> 1]);
    if (ratio >= 2)
      return {
        reason: "size",
        title: { ko: `평소보다 ${ratio}배 커요.`, en: `That is ${ratio} times your usual size.` },
        line: { ko: "마지막 매매는 손실이었어요", en: "Your last trade was a loss" },
      };
  }
  return undefined;
}
