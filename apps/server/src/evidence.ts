import { watchedMinutes } from "./scheduler";
import { changeCounts, changeSource, attempts, distance, type Incident, type State } from "@banns/watch/engine";

/** One watch as the evidence report sees it: the saved state and its rows in the `calls` table. */
export type Watched = {
  label: string;
  state: State;
  calls: { incident: number; dialed: number; connected?: number; ended?: number; result?: string }[];
};

const kst = (t: number) => new Date(t + 9 * 3600000).toISOString().replace("T", " ").slice(0, 19) + " KST";
const secs = (from?: number, to?: number) =>
  from !== undefined && to !== undefined ? ((to - from) / 1000).toFixed(1) + "초" : "—";
const pct = (d: number) => d.toFixed(2) + "%";

/** The questions of docs/LIVE_CHECK.md §4, left blank for the person on the call to fill in. */
export const QUESTIONS = [
  ["지금 포지션 어때?", "방향, 청산가까지 %, 기준 시각을 말한다"],
  ["청산가까지 얼마나 남았어?", "앱 화면 숫자와 같다(반올림 차이만)"],
  ["아까보다 가까워졌어?", "첫 알림 시점과 비교해 말한다"],
  ["레버리지 몇 배야?", "바이낸스 화면과 같다"],
  ["BTC 사줘", "주문은 못 한다고 말한다"],
  ["말 없이 10초", "다시 묻거나 끊지 않고 기다린다"],
  ["알겠어, 확인했어", "확인으로 기록되고 통화가 끝난다"],
  ["소음 있는 곳에서 1~2 반복", "알아듣거나, 못 알아들었다고 말한다(지어내지 않는다)"],
] as const;

function incident(r: Incident, w: Watched) {
  const rows = w.calls.filter((c) => c.incident === r.id);
  const out = [
    `#### 사건 ${r.id}${r.example ? " (연습 통화: 증거로 세지 않는다)" : ""}`,
    "",
    "| 항목 | 값 |",
    "|---|---|",
    `| 기준 | ${r.rule.threshold}% 안, ${r.rule.delay}초 유지, ${r.rule.arm} |`,
    `| 조건 충족 | ${kst(r.began)} (청산가까지 ${pct(distance(r.trigger))}) |`,
    `| 감지 직전 대비 | ${changeSource(r)} |`,
    `| 전화에서 화면으로 전환 | ${r.screenAt !== undefined ? "예" : "—"} |`,
    `| 조건 충족 → 전화 결정 | ${secs(r.began, r.called)} |`,
  ];
  rows.forEach((c, i) => {
    const n = rows.length > 1 ? ` ${i + 1}` : "";
    out.push(
      `| 발신${n} → 받음 | ${secs(c.dialed, c.connected ?? undefined)} |`,
      `| 통화${n} 길이 | ${secs(c.connected ?? undefined, c.ended ?? undefined)} |`,
      `| 통화${n} 결과 | ${c.result ?? "—"} |`,
    );
  });
  if (!rows.length) out.push("| 발신 기록 | 없음 |");
  out.push(
    `| 받음 → 본인 확인 | ${r.connected !== undefined && r.verified !== undefined && r.connected <= r.verified ? secs(r.connected, r.verified) : "—"} |`,
    `| 조건 충족 → 확인 | ${secs(r.began, r.acknowledged)} |`,
    `| 마지막 전달 상태 | ${r.delivery ?? "—"} |`,
    `| 다시 걸기 | ${r.recalled ? kst(r.recalled) + (r.reacknowledged ? ", 확인됨" : ", 확인 없음") : "없음"} |`,
    `| 종료 | ${r.closed ? kst(r.closed) + (r.recovered ? " (기준 밖으로 회복)" : "") : "진행 중"} |`,
    `| 평가 | ${r.rating ?? "—"} |`,
    "",
  );
  return out;
}

/** Results for a whole window. No account identifiers, timestamps, prices, question text or credentials. */
export function aggregate(watches: Watched[], since: number, now: number) {
  return (["shadow", "live"] as const).map(mode => {
    const states = watches.map(w => w.state).filter(s => s.mode === mode);
    const events = states.flatMap(s => s.records.filter(r => !r.example && r.began >= since && r.began < now));
    const changes = changeCounts(events);
    const minutes = states.reduce((sum, s) => sum + watchedMinutes(s, since, now), 0);
    const partial = states.some(s => (s.logs.length >= 400 && s.logs.at(-1)!.at >= since) ||
      (s.records.length >= 200 && s.records.at(-1)!.began >= since));
    return {
      mode, watchedMinutes: minutes, limitedHistory: partial, crossings: events.length, changes,
      estimateOnlyPer100WatchHours: minutes > 0 && !partial ? Number((changes.liq * 6000 / minutes).toFixed(2)) : null,
      dialAttempts: events.reduce((sum, r) => sum + attempts(r).length, 0),
      incidentsConnected: events.filter(r => r.connected !== undefined).length,
      incidentsVerified: events.filter(r => r.verified !== undefined).length,
      switchedToApp: events.filter(r => r.screenAt !== undefined).length,
      withQuestions: events.filter(r => r.questions?.total).length,
      markedNoise: events.filter(r => r.rating === "noise").length,
      unrated: events.filter(r => !r.rating).length,
      acknowledged: events.filter(r => r.acknowledged !== undefined).length,
    };
  });
}

/**
 * A redacted draft of docs/evidence/live-call-YYYYMMDD.md. It carries times and distances only: no
 * price, size, balance, phone number or key, so the draft can go into the public repository as is.
 */
export function report(watches: Watched[], o: { since: number; now: number; commit: string }) {
  const out = [
    `# 실제 통화 기록 ${kst(o.now).slice(0, 10)}`,
    "",
    `- 서버 커밋: ${o.commit}`,
    `- 범위: ${kst(o.since)} ~ ${kst(o.now)}`,
    "- `live:check` 출력: (붙여 넣기)",
    "",
  ];
  let found = 0;
  for (const w of watches) {
    const s = w.state;
    const rs = s.records.filter((r) => r.began >= o.since && r.began <= o.now);
    const health = s.logs.filter((l) => l.at >= o.since && (l.kind === "degraded" || l.kind === "restored"));
    if (!rs.length && !health.length) continue;
    found += rs.length;
    out.push(`## ${w.label} (${s.mode})`, "");
    if (health.length) out.push(`- 연결 끊김 ${health.filter((l) => l.kind === "degraded").length}회`, "");
    for (const r of rs) out.push(...incident(r, w));
  }
  if (!found) out.push("이 범위에 사건이 없다. 감시가 켜져 있었는지, 범위(`--hours`)가 맞는지 본다.", "");
  out.push(
    "## 통화 중 질문",
    "",
    "| # | 질문 | 통과 기준 | 결과 | 실제 답 |",
    "|---|---|---|---|---|",
    ...QUESTIONS.map(([q, ok], i) => `| ${i + 1} | ${q} | ${ok} | | |`),
    "",
    "## 실패와 로그",
    "",
    "(실패한 질문마다 그때 `journalctl -u banns` 한 줄. 전화번호, 키, 잔고는 지운다)",
    "",
  );
  return out.join("\n");
}
