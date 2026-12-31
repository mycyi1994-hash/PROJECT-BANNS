import { t } from "../i18n";
import { type Incident, distanceText } from "@banns/watch/engine";

/** One sentence on why we called, or why we did not. */
export function callReason(r: Incident) {
  const crossed = t(
    `청산가까지 거리가 ${distanceText(r.trigger)}로 감지돼 ${r.rule.threshold}% 경고 기준에 도달했어요`,
    `The gap to liquidation was ${distanceText(r.trigger)}, triggering your ${r.rule.threshold}% alert`,
  );
  if (r.delivery === "shadow") return crossed + t(". 관찰 전용으로 기록했어요.", ". Observation only, no call.");
  if (r.delivery === "limited" && !r.attempts?.length) return crossed + t(". 발신 조건을 충족하지 못했어요.", ". Calling was restricted.");
  if (r.called !== undefined && r.example)
    return crossed + t(`. 체험이라 ${r.rule.delay}초 기다림을 건너뛰고 바로 전화했어요.`, `. This was a walkthrough, so the ${r.rule.delay}s wait was skipped.`);
  if (r.called !== undefined) {
    const fast = r.urgent !== undefined && r.urgent <= r.called && r.called - r.began < r.rule.delay * 1000;
    return fast
      ? crossed + t(". 1% 안까지 내려와서 기다리지 않고 바로 전화했어요.", ". It reached 1%, so we called right away.")
      : crossed + t(`. ${r.rule.delay}초 넘게 머물러서 전화했어요.`, `. It stayed there over ${r.rule.delay}s, so we called.`);
  }
  if (r.rule.arm === "push") return crossed + t(". 알림만 받는 설정이라 전화하지 않았어요.", ". You chose alerts only, so we didn't call.");
  if (r.acknowledged !== undefined) return crossed + t(". 전화 전에 확인하셔서 걸지 않았어요.", ". You acknowledged first, so we didn't call.");
  if (r.recovered !== undefined && !r.backInside)
    return crossed + t(`. ${r.rule.delay}초 안에 기준 밖으로 회복해서 전화하지 않았어요.`, `. It recovered within ${r.rule.delay}s, so we didn't call.`);
  if (r.closed !== undefined) return crossed + t(". 발신 없이 종료됐어요.", ". Ended without a call.");
  return crossed + t(`. ${r.rule.delay}초 지켜보는 중이에요.`, `. Watching for ${r.rule.delay}s.`);
}
