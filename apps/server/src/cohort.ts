import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

/** One disjoint, consented field cohort at one offered USD price. Never import participant rows. */
type Cohort = {
  channel: string;
  priceCents: number;
  invited: number;
  declined: number;
  started: number;
  dueDay7: number;
  missingDay7: number;
  voluntarySecondNight: number;
  offered: number;
  paidContinuations: number;
  paidAfterReuse: number;
  receivedCents: number | null;
  completedCalls: number;
  failedCalls: number;
  // Mutually exclusive costs, in cents. Failed attempts are split out of the other lines.
  carrierCents: number | null;
  speechCents: number | null;
  modelCents: number | null;
  failureCents: number | null;
};
const ratio = (n: number, d: number) => d ? Number((n / d).toFixed(4)) : null;
const count = (v: unknown) => typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && v <= 1e12;
const fields = ["priceCents", "invited", "declined", "started", "dueDay7", "missingDay7",
  "voluntarySecondNight", "offered", "paidContinuations", "paidAfterReuse", "completedCalls", "failedCalls"] as const;
const costs = ["carrierCents", "speechCents", "modelCents", "failureCents"] as const;

export function fieldReport(input: Cohort[]) {
  if (!Array.isArray(input) || input.length === 0) throw Error("One or more aggregate cohorts required");
  const seen = new Set<string>();
  return input.map((row, i) => {
    const issue = "Invalid field cohort at row " + (i + 1);
    if (!row || typeof row.channel !== "string" || !/^C[0-9]{2}$/.test(row.channel) ||
      Object.keys(row).some(k => ![...fields, ...costs, "receivedCents", "channel"].includes(k)) ||
      !fields.every(k => count(row[k])) || !costs.every(k => row[k] === null || count(row[k])) ||
      !(row.receivedCents === null || count(row.receivedCents))) throw Error(issue);
    const key = row.channel + "-" + row.priceCents;
    if (seen.has(key) || row.started + row.declined > row.invited ||
      row.dueDay7 > row.started || row.voluntarySecondNight + row.missingDay7 > row.dueDay7 ||
      row.offered > row.started || row.paidContinuations > row.offered ||
      row.paidAfterReuse > Math.min(row.voluntarySecondNight, row.paidContinuations) ||
      (!row.priceCents && row.paidContinuations) || (!row.paidContinuations && row.receivedCents)) throw Error(issue);
    seen.add(key);
    const spend = costs.every(k => row[k] !== null) ? costs.reduce((sum, k) => sum + row[k]!, 0) : null;
    const contribution = spend === null || row.receivedCents === null ? null : row.receivedCents - spend;
    return {
      ...row,
      pendingDay7: row.started - row.dueDay7,
      startRate: ratio(row.started, row.invited),
      // Do not drop participants lost to follow-up from the denominator.
      confirmedReuseRate: ratio(row.voluntarySecondNight, row.dueDay7),
      paidRate: ratio(row.paidContinuations, row.offered),
      directCostCents: spend,
      costPerCompletedCallCents: spend === null ? null : ratio(spend, row.completedCalls),
      contributionCents: contribution,
      contributionPerPayerCents: contribution === null ? null : ratio(contribution, row.paidContinuations),
    };
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 3) throw Error("Provide one private aggregate JSON file");
  let rows;
  try {
    rows = JSON.parse(readFileSync(process.argv[2], "utf8"));
  } catch {
    throw Error("Cannot read aggregate JSON");
  }
  console.log(JSON.stringify(fieldReport(rows), null, 2));
}
