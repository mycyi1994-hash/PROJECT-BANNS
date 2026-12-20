import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import type { exportResults } from "@banns/watch/session";

type Report = ReturnType<typeof exportResults>;
type Trial = Report["observations"][number];
const codes = { push: "A", fixed: "B", dialog: "C" } as const;
const orders = ["ABC", "ACB", "BAC", "BCA", "CAB", "CBA"];
export const plan = Array.from({ length: 12 }, (_, i) => ({
  participant: "P" + String(i + 1).padStart(2, "0"),
  order: orders[i % 6],
}));

function success(t: Trial) {
  return (
    t.score === true &&
    t.secondsToScore !== null &&
    Number.isFinite(t.secondsToScore) &&
    t.secondsToScore >= 0 &&
    t.secondsToScore <= 60 &&
    (t.arm === "push" ||
      (t.verified &&
        t.secondsToVerify !== null &&
        t.secondsToVerify >= 0 &&
        t.secondsToVerify <= t.secondsToScore &&
        t.delivery !== "missed" &&
        t.delivery !== "failed"))
  );
}

/** One exported rehearsal per participant. Keep misses in the denominator. No price, name or phone fields. */
export function compare(files: Report[]) {
  if (!files.length || files.length > plan.length)
    throw Error("Supply one to twelve participant files in P01–P12 order.");
  const pairs = { both: 0, dialogOnly: 0, fixedOnly: 0, neither: 0 };
  const correct = { push: 0, fixed: 0, dialog: 0 };
  const delivery = { missed: 0, failed: 0, limited: 0, unverified: 0, interrupted: 0 };
  let missingAnswers = 0;
  const invalidOrder: string[] = [];
  const incompleteSetup: string[] = [];
  const seen = new Set<string>();
  for (const [i, report] of files.entries()) {
    const { participant, order } = plan[i];
    if (
      report.mode !== "rehearsal" ||
      report.includesDemoExamples !== false ||
      !Array.isArray(report.observations) ||
      report.observations.length !== 3
    )
      throw Error(participant + " requires exactly three rehearsal observations. Never mix demo or live data.");
    const trials = [...report.observations].sort((a, b) => a.incident - b.incident);
    if (
      new Set(trials.map((t) => t.incident)).size !== 3 ||
      !trials.every((t) => Number.isSafeInteger(t.incident)) ||
      !orders.includes(trials.map((t) => codes[t.arm]).join(""))
    )
      throw Error(participant + " needs one distinct event for A, B and C.");
    // Catch accidental re-use of exactly the same nonempty timing series, without tracking identity.
    const key = JSON.stringify(trials.map((t) => [t.arm, t.secondsToConnect, t.secondsToScore, t.secondsToAck]));
    if (trials.some((t) => t.secondsToScore != null || t.secondsToConnect != null)) {
      if (seen.has(key)) throw Error(participant + " duplicates another timing series. Check the input files.");
      seen.add(key);
    }
    if (trials.map((t) => codes[t.arm]).join("") !== order) invalidOrder.push(participant);
    if (trials.some((t) => !t.pushConfigured || t.delay !== 15 || t.limit !== 3)) incompleteSetup.push(participant);
    const ok = { push: false, fixed: false, dialog: false };
    for (const t of trials) {
      if (t.delivery === "missed" || t.delivery === "failed" || t.delivery === "limited") delivery[t.delivery]++;
      if (t.arm !== "push" && !t.verified) delivery.unverified++;
      if (t.interrupted) delivery.interrupted++;
      if (t.score == null) missingAnswers++;
      if (success(t)) {
        ok[t.arm] = true;
        correct[t.arm]++;
      }
    }
    pairs[ok.fixed ? (ok.dialog ? "both" : "fixedOnly") : ok.dialog ? "dialogOnly" : "neither"]++;
  }
  return {
    participants: files.length,
    missingParticipants: plan.length - files.length,
    delivery,
    planned: plan.length,
    trials: files.length * 3,
    correct,
    missingAnswers,
    pairs,
    dialogMinusFixed: correct.dialog - correct.fixed,
    orderDeviations: invalidOrder,
    setupDeviations: incompleteSetup,
  };
}

/** Optional independent audit. Unknown speech quality never counts as zero errors. */
export function evaluate(result: ReturnType<typeof compare>, audit?: { reviewedCalls: number; wrongNumbers: number; disclosedBeforeVerification: number }) {
  const complete = result.participants === plan.length && !result.orderDeviations.length && !result.setupDeviations.length;
  if (!audit) return { complete, decision: "awaiting audit" };
  const expected = result.participants * 2;
  if (![audit.reviewedCalls, audit.wrongNumbers, audit.disclosedBeforeVerification].every(n => Number.isSafeInteger(n) && n >= 0)
    || audit.reviewedCalls > expected) throw Error("Invalid call audit");
  const safe = audit.wrongNumbers === 0 && audit.disclosedBeforeVerification === 0;
  const ready = complete && safe && audit.reviewedCalls === expected && result.dialogMinusFixed >= 3;
  return { complete, decision: ready ? "consider follow-up study" : "hold", audit };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const paths = process.argv.slice(2);
  const auditFile = paths[0] === "--audit" ? paths.splice(0, 2)[1] : undefined;
  if (!paths.length) console.table(plan);
  else {
    const reports = paths.map((path) => JSON.parse(readFileSync(path, "utf8")));
    const result = compare(reports);
    const audit = auditFile ? JSON.parse(readFileSync(auditFile, "utf8")) : undefined;
    console.log(JSON.stringify({ ...result, ...evaluate(result, audit) }, null, 2));
  }
}
