import type Anthropic from "@anthropic-ai/sdk";
import { unsupported } from "./numbers";
import { advises } from "./advice";
import type { Habit, HabitId } from "./habits";

/**
 * The morning brief. The server gathers what happened overnight into `BriefFacts`; everything said
 * comes from those facts. Suggestions are found by fixed rules over the records, never by the model,
 * so each one carries the counts it rests on. Claude only turns the facts into a few spoken sentences,
 * under the same number rule as chat; if it cannot, the brief is the template text.
 */
export type BriefIncident = {
  began: number;
  /** Distance to liquidation, in points, when the alert began. */
  triggerPct: number;
  urgent: boolean;
  called: boolean;
  acknowledged: boolean;
  /** Seconds from the alert to the position leaving the limit again, if it did. */
  recoveredAfter?: number;
};
export type BriefFacts = {
  lang: "ko" | "en";
  from: number;
  to: number;
  watch?: {
    active: boolean;
    threshold: number;
    delay: 15 | 30;
    watchedMinutes: number;
    closestPct?: number;
    closestAt?: number;
    incidents: BriefIncident[];
  };
  calls: { dialed: number; connected: number; missed: number };
  vault?:
    | { status: "unavailable" }
    | {
        status: "ok";
        balance: string;
        spentToday: string;
        dailyLimit: string;
        paused: boolean;
        /** Owner-signed loosening still waiting out its delay, as ready times. */
        waiting: number[];
        /** Queued changes the server put into force tonight (anyone may call apply). */
        applied: string[];
      };
  actions: {
    done: { tool: string; summary?: string; tx?: string }[];
    refused: { tool: string; reason: string }[];
    /** Stopped by the kernel before reaching the chain. */
    blocked: number;
  };
};
/** The longer record the suggestion rules look at: the last three days. */
export type BriefHistory = {
  delay: 15 | 30;
  incidents: BriefIncident[];
  calls: { dialed: number; connected: boolean }[];
  refusals: number;
  /** Habits found in the last 30 days of trades that the user has not heard about this week. */
  habits?: Habit[];
};
export type Suggestion = {
  id: "wait_longer" | "missed_calls" | "refused_attempts" | HabitId;
  evidence: Record<string, number>;
  /** A change the owner can apply in the watch settings. Nothing is applied for them. */
  change?: { delay: 30 };
  text: { ko: string; en: string };
};

const SHORT_ALERT = 30;

/** Fixed rules over three days of records. Each fires only with enough evidence to show. */
export function suggest(h: BriefHistory): Suggestion[] {
  const out: Suggestion[] = [];
  // Ordinary alerts that cleared by themselves within 30 seconds: waiting longer would have skipped them.
  // Urgent ones (inside 1%) are never delayed, so they are left out of the count and the change.
  const normal = h.incidents.filter((r) => !r.urgent);
  const brief = normal.filter((r) => r.recoveredAfter !== undefined && r.recoveredAfter < SHORT_ALERT);
  if (h.delay === 15 && normal.length >= 3 && brief.length * 10 >= normal.length * 6)
    out.push({
      id: "wait_longer",
      evidence: { alerts: normal.length, clearedWithin30s: brief.length },
      change: { delay: 30 },
      text: {
        ko: `사흘간 일반 경고 ${normal.length}건 중 ${brief.length}건이 30초 안에 저절로 풀렸어요. 긴급 경고는 그대로 두고, 일반 경고만 30초 기다린 뒤 알리도록 바꿔 볼까요?`,
        en: `Over three days, ${brief.length} of ${normal.length} ordinary alerts cleared by themselves within 30 seconds. Keep urgent alerts as they are and wait 30 seconds before ordinary ones?`,
      },
    });
  const missed = h.calls.filter((c) => !c.connected).length;
  if (missed >= 2)
    out.push({
      id: "missed_calls",
      evidence: { calls: h.calls.length, missed },
      text: {
        ko: `사흘간 전화 ${h.calls.length}통 중 ${missed}통을 받지 못하셨어요. 방해 금지 모드에서 Banns 번호를 예외로 두면 밤에도 울려요.`,
        en: `You missed ${missed} of ${h.calls.length} calls over three days. Allow the Banns number through Do Not Disturb so it rings at night.`,
      },
    });
  if (h.refusals >= 3)
    out.push({
      id: "refused_attempts",
      evidence: { refused: h.refusals },
      text: {
        ko: `사흘간 비서가 시도했다가 막힌 돈 관련 행동이 ${h.refusals}건이에요. 전달한 메시지 중 송금을 요구한 것이 있었는지 확인해 보세요.`,
        en: `${h.refusals} money actions were stopped over three days. Check whether a message you forwarded asked for a transfer.`,
      },
    });
  // One trading habit at a time, with the question that goes with it: the user decides what to do about it.
  const habit = h.habits?.[0];
  if (habit)
    out.push({
      id: habit.id,
      evidence: habit.evidence,
      text: {
        ko: habit.text.ko + " 다음에 비슷한 상황이 오면 들어가기 전에 저랑 한 번 얘기해 볼까요?",
        en: habit.text.en + " Next time you're in that spot, want to talk it through with me before you go in?",
      },
    });
  return out;
}

/** "07:12" in Korea time. Times are given to the model already written, so it never works them out. */
export const kst = (at: number) => new Date(at + 9 * 3600000).toISOString().slice(11, 16);
const pct = (n: number) => n.toFixed(2) + "%";
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const hours = (minutes: number) => Math.round((minutes / 60) * 10) / 10;

/** The brief as fixed sentences over the facts. Also the fallback when the model fails the number rule. */
export function template(f: BriefFacts, s: Suggestion[]): string {
  const ko = f.lang === "ko";
  const out: string[] = [];
  const w = f.watch;
  if (!w || (!w.watchedMinutes && !w.incidents.length))
    out.push(ko ? "어젯밤에는 감시가 켜져 있지 않았어요." : "Your watch was not on last night.");
  else {
    out.push(
      ko
        ? `어젯밤 ${hours(w.watchedMinutes)}시간 감시했어요.` +
            (w.closestPct !== undefined
              ? ` 청산가에 가장 가까웠던 건 ${kst(w.closestAt!)}, ${pct(w.closestPct)}예요.`
              : "")
        : `I watched for ${hours(w.watchedMinutes)} hours last night.` +
            (w.closestPct !== undefined
              ? ` Closest to liquidation: ${pct(w.closestPct)} at ${kst(w.closestAt!)}.`
              : ""),
    );
    const urgent = w.incidents.filter((r) => r.urgent).length;
    if (!w.incidents.length)
      out.push(
        ko ? `기준 ${w.threshold}% 안으로 들어온 적은 없어요.` : `It never came within your ${w.threshold}% limit.`,
      );
    else
      out.push(
        ko
          ? `경고 ${w.incidents.length}건` +
              (urgent ? `(긴급 ${urgent}건)` : "") +
              `, 전화 ${f.calls.dialed}통` +
              (f.calls.missed ? `(못 받음 ${f.calls.missed}통)` : "") +
              "이었어요."
          : plural(w.incidents.length, "alert", "alerts") +
              (urgent ? ` (${urgent} urgent)` : "") +
              `, ${plural(f.calls.dialed, "call", "calls")}` +
              (f.calls.missed ? ` (${f.calls.missed} missed)` : "") +
              ".",
      );
  }
  const a = f.actions;
  if (a.done.length || a.refused.length || a.blocked)
    out.push(
      ko
        ? `금고 행동은 실행 ${a.done.length}건, 금고 거절 ${a.refused.length}건, 커널 차단 ${a.blocked}건이에요.`
        : `Vault actions: ${a.done.length} done, ${a.refused.length} refused by the vault, ${a.blocked} stopped by the kernel.`,
    );
  const v = f.vault;
  if (v?.status === "ok") {
    out.push(
      ko
        ? `금고 잔고는 ${v.balance} USDT` + (v.paused ? "이고 지금 멈춰 있어요." : "예요.")
        : `The vault holds ${v.balance} USDT` + (v.paused ? " and is paused." : "."),
    );
    if (v.applied.length)
      out.push(
        ko
          ? "서명하신 규칙 완화가 대기를 마쳐 적용됐어요."
          : "The looser rules you signed finished waiting and now apply.",
      );
    else if (v.waiting.length)
      out.push(
        ko
          ? `서명하신 규칙 완화는 ${kst(v.waiting[0])}에 적용돼요.`
          : `The looser rules you signed apply at ${kst(v.waiting[0])}.`,
      );
  }
  for (const x of s.slice(0, 2)) out.push(x.text[f.lang]);
  return out.join(" ");
}

/** The facts as the model sees them: numbers already rounded, times already written. */
function forModel(f: BriefFacts, s: Suggestion[]) {
  const w = f.watch;
  return {
    language: f.lang === "ko" ? "Korean" : "English",
    watch: w && {
      active: w.active,
      limitPct: w.threshold,
      watchedHours: hours(w.watchedMinutes),
      closest:
        w.closestPct !== undefined ? { distancePct: Number(w.closestPct.toFixed(2)), time: kst(w.closestAt!) } : null,
      alerts: w.incidents.map((r) => ({
        time: kst(r.began),
        distancePct: Number(r.triggerPct.toFixed(2)),
        urgent: r.urgent,
        called: r.called,
        acknowledged: r.acknowledged,
        clearedAfterSeconds: r.recoveredAfter ?? null,
      })),
    },
    calls: f.calls,
    vault:
      f.vault?.status === "ok"
        ? {
            balanceUsdt: f.vault.balance,
            spentTodayUsdt: f.vault.spentToday,
            dailyLimitUsdt: f.vault.dailyLimit,
            paused: f.vault.paused,
            looserRulesApplyAt: f.vault.waiting.map(kst),
            appliedTonight: f.vault.applied,
          }
        : (f.vault?.status ?? "not linked"),
    vaultActions: {
      done: f.actions.done.length,
      refusedByVault: f.actions.refused.map((r) => r.reason),
      stoppedByKernel: f.actions.blocked,
    },
    suggestions: s.slice(0, 2).map((x) => x.text[f.lang]),
  };
}

const SYSTEM = [
  "You write a morning brief for one crypto futures trader from the facts you are given, to be read aloud.",
  "- Three to five short sentences, no headings or lists. Say first whether anything needed them overnight.",
  "- Use only numbers and times that appear in the facts, written the same way. Do not calculate anything.",
  "- If suggestions are given, end with them in your own words, keeping their numbers and any question. Add no other advice and no predictions.",
  "- Korean: warm, plain 해요체.",
].join("\n");

export const BRIEF_MODEL = "claude-opus-5-5";

/** Claude writes the brief from the facts; any number not in them sends it back to the template. */
export async function writeBrief(f: BriefFacts, s: Suggestion[], client?: Anthropic, model = BRIEF_MODEL) {
  const fallback = template(f, s);
  if (!client) return { text: fallback, by: "template" as const };
  const facts = JSON.stringify(forModel(f, s));
  try {
    const res = await client.beta.messages.create({
      model,
      max_tokens: 2000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low" },
      system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: `<facts>${facts}</facts>` }],
    });
    if (res.stop_reason !== "end_turn") return { text: fallback, by: "template" as const };
    const text = res.content
      .flatMap((b) => (b.type === "text" ? [b.text] : []))
      .join(" ")
      .trim();
    if (!text || text.length > 1200 || unsupported(text, [facts, fallback]).length || advises(text).length)
      return { text: fallback, by: "template" as const };
    return { text, by: "claude" as const };
  } catch {
    return { text: fallback, by: "template" as const };
  }
}
