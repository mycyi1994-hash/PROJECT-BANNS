import { t } from "./i18n";

const say = (n: number, digits: number) => Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
/** $1,284 */
export const dollars = (n: number) => (n <= -0.5 ? "−$" : "$") + say(n, 0);
/** $42.10 */
export const cents = (n: number) => (n <= -0.005 ? "−$" : "$") + say(n, 2);
/** +$42.10 */
export const signed = (n: number) => (n >= 0.005 ? "+" : "") + cents(n);
export const shortPrice = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: n >= 1000 ? 0 : 2 });

/** What went wrong, in words that say what to do. */
export function trouble(e: unknown) {
  const { code, message } = e as { code?: number; message?: string };
  if (message === "wait") return t("한 시간에 한 번 받을 수 있어요", "You can get it once an hour");
  if (message === "faucet closed" || message === "faucet refused") return t("지금은 연습 달러를 받을 수 없어요", "Play money is not available right now");
  if (message === "held") return t("이 코인은 이미 들고 있어요", "You already hold this coin");
  if (message === "stop") return t("손절이 걸리지 않아 바로 닫았어요", "The stop was refused, so the trade was closed at once");
  if (message === "unfilled") return t("체결되지 않았어요", "The order was not filled");
  if (code === -2019) return t("남은 돈보다 커요", "That is more than you have free");
  if (typeof code === "number" && code < 0) return t(`Aster가 거절했어요 (${code})`, `Aster refused it (${code})`);
  return t("Aster에 연결하지 못했어요. 잔고를 확인하고 다시 해 주세요", "Could not reach Aster. Check your balance and try again");
}
