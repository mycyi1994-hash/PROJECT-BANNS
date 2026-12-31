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
    t.change !== "unknown" &&
    t.secondsToScore !== null &&
    Number.isFinite(t.secondsToScore) &&
    t.secondsToScore >= 0 &&
    t.secondsToScore <= 60 &&
    (t.arm === "push" ||
      (t.verified === true &&
        !t.screenOnly &&
        t.secondsToConnect !== null && Number.isFinite(t.secondsToConnect) &&
        t.secondsToConnect >= 0 &&
        t.secondsToVerify !== null && Number.isFinite(t.secondsToVerify) &&
        t.secondsToVerify >= t.secondsToConnect &&
        t.secondsToVerify <= t.secondsToScore &&
        (t.delivery === "verified" || t.delivery === "ended")))
  );
}

function phoneStats(trials: Trial[]) {
  const waits: number[] = [];
  let connected = 0, switched = 0, wrongCodes = 0, verified = 0, withQuestions = 0;
  let questions = 0, ambiguous = 0, resolved = 0, missingTelemetry = 0;
  for (const t of trials) {
    if (t.secondsToConnect !== null && Number.isFinite(t.secondsToConnect) && t.secondsToConnect >= 0) {
      connected++;
      if (t.verified && t.secondsToVerify !== null && Number.isFinite(t.secondsToVerify) && t.secondsToVerify >= t.secondsToConnect) {
        verified++;
        waits.push(t.secondsToVerify - t.secondsToConnect);
      }
    }
    if (t.screenOnly === true) switched++;
    if (t.questions === undefined) {
      missingTelemetry++;
      continue;
    }
    if (![t.questions, t.ambiguous, t.resolved, t.wrongCodes].every(n => Number.isSafeInteger(n) && n >= 0)
      || t.resolved > t.ambiguous || t.ambiguous > t.questions || typeof t.screenOnly !== "boolean")
      throw Error("Invalid call counters");
    wrongCodes += t.wrongCodes;
    if (t.questions) withQuestions++;
    questions += t.questions;
    ambiguous += t.ambiguous;
    resolved += t.resolved;
  }
  return {
    assigned: trials.length, connected, verified, unverifiedAfterPickup: connected - verified,
    switched, wrongCodes, missingTelemetry,
    meanVerifySeconds: waits.length ? Number((waits.reduce((sum, v) => sum + v, 0) / waits.length).toFixed(2)) : null,
    withQuestions, questions, localUnknown: ambiguous, modelLabeled: resolved,
  };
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
  const phones: { fixed: Trial[]; dialog: Trial[] } = { fixed: [], dialog: [] };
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
    if (trials.some((t) => t.change === "unknown" || !t.pushConfigured || t.delay !== 15 || t.limit !== 3)) incompleteSetup.push(participant);
    const ok = { push: false, fixed: false, dialog: false };
    for (const t of trials) {
      if (t.arm !== "push") phones[t.arm].push(t);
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
    phones: { fixed: phoneStats(phones.fixed), dialog: phoneStats(phones.dialog) },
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
type Audit = {
  reviewedCalls: number; wrongNumbers: number; disclosedBeforeVerification: number;
  // Optional human adjudication of this same set of classified questions.
  intent?: { bothCorrect: number; localOnly: number; assistedOnly: number; bothWrong: number };
};
export function evaluate(result: ReturnType<typeof compare>, audit?: Audit) {
  const complete = result.participants === plan.length && !result.orderDeviations.length && !result.setupDeviations.length;
  if (!audit) return { complete, decision: "awaiting audit" };
  const expected = result.participants * 2;
  if (![audit.reviewedCalls, audit.wrongNumbers, audit.disclosedBeforeVerification].every(n => Number.isSafeInteger(n) && n >= 0)
    || audit.reviewedCalls > expected) throw Error("Invalid call audit");
  const safe = audit.wrongNumbers === 0 && audit.disclosedBeforeVerification === 0;
  const ready = complete && safe && audit.reviewedCalls === expected && result.dialogMinusFixed >= 3;
  const { reviewedCalls, wrongNumbers, disclosedBeforeVerification, intent } = audit;
  let classification;
  if (intent) {
    const { bothCorrect, localOnly, assistedOnly, bothWrong } = intent;
    const reviewed = bothCorrect + localOnly + assistedOnly + bothWrong;
    if (![bothCorrect, localOnly, assistedOnly, bothWrong].every(n => Number.isSafeInteger(n) && n >= 0)
      || reviewed > result.phones.dialog.questions || localOnly + assistedOnly > result.phones.dialog.modelLabeled)
      throw Error("Invalid intent audit");
    classification = {
      reviewed, unreviewed: result.phones.dialog.questions - reviewed,
      localCorrect: bothCorrect + localOnly, assistedCorrect: bothCorrect + assistedOnly,
      corrections: assistedOnly, regressions: localOnly,
    };
  }
  return { complete, decision: ready ? "consider follow-up study" : "hold",
    audit: { reviewedCalls, wrongNumbers, disclosedBeforeVerification }, classification };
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
