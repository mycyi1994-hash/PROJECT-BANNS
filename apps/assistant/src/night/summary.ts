import { attempts, type State } from "@banns/watch/engine";
import { kstTime } from "@banns/watch/voice";
import { t } from "../i18n";

const NIGHT = 18 * 3600_000;

/** One line on the night: when it called, whether it was acknowledged, and where it stands now. */
export function nightLine(s: State, now: number): string | undefined {
  const records = s.records.filter((r) => now - r.began < NIGHT);
  const ran = s.logs.some((l) => now - l.at < NIGHT);
  if (!records.length && !ran) return undefined;
  const last = records[0];
  if (!last) return t("최근 감시 기록 있음 · 경보 없음", "Watch activity · no alerts recorded");
  const calls = records.reduce((n, r) => n + attempts(r).length, 0);
  const at = kstTime(last.began).slice(0, 5);
  const detail = last.delivery === "shadow" ? t("관찰 전용", "Observation only")
    : last.delivery === "limited" ? t("발신 제한", "Call limited")
    : last.recovered !== undefined && !last.backInside ? t("기준 밖으로 회복 기록", "Recovery recorded")
    : last.acknowledged ? t("확인함", "Acknowledged") : t("기준 진입", "Limit reached");
  return at + " · " + detail + " · " + t("총 발신 ", "Total calls ") + calls + t("회", "");
}
