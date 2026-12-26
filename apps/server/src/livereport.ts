import { DatabaseSync } from "node:sqlite";
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { State } from "@banns/watch/engine";
import { aggregate, report, type Watched } from "./evidence";

/**
 * Prints a draft of docs/evidence/live-call-YYYYMMDD.md from the server's own records: when the
 * condition was met, when the watch decided to call, when the phone answered, when the owner
 * acknowledged. Opens the data files read-only and needs no key: watch state and call rows are not
 * sealed, and the draft leaves out prices, sizes, phone numbers and keys.
 *
 *   npm run live:report -w @banns/server              (last 24 hours)
 *   npm run live:report -w @banns/server -- --hours 6
 */
const env = process.env;
const dir = env.WATCH_DATA_DIR || fileURLToPath(new URL("../data/", import.meta.url));
const at = process.argv.indexOf("--hours");
const hours = at > 0 ? Number(process.argv[at + 1]) : 24;
if (!(hours > 0 && hours <= 720)) throw Error("--hours must be positive and within the 30-day retention window");
const now = Date.now();
const watches: Watched[] = [];

const multi = dir + "/banns.sqlite";
if (existsSync(multi)) {
  const db = new DatabaseSync(multi, { readOnly: true });
  for (const row of db.prepare("SELECT user_id, payload FROM watch ORDER BY user_id").all()) {
    const id = Number(row.user_id);
    const calls = db
      .prepare("SELECT incident, dialed, connected, ended, result FROM calls WHERE user_id=? ORDER BY id")
      .all(id) as Watched["calls"];
    watches.push({
      label: `참가자 ${watches.length + 1}`,
      state: (JSON.parse(String(row.payload)) as { book: { state: State } }).book.state,
      calls,
    });
  }
  db.close();
}
const single = dir + "/watch.sqlite";
if (existsSync(single)) {
  const db = new DatabaseSync(single, { readOnly: true });
  for (const row of db.prepare("SELECT payload FROM watches").all()) {
    const state = (JSON.parse(String(row.payload)) as { book: { state: State } }).book.state;
    // A single-owner server has no calls table: its incidents still carry called, connected and verified.
    watches.push({ label: "운영자", state, calls: [] });
  }
  db.close();
}
if (!watches.length) {
  console.error(`No watch data in ${dir}. Set WATCH_DATA_DIR (on the VPS: /var/lib/banns).`);
  process.exit(1);
}

let commit = env.BANNS_COMMIT ?? "";
if (!commit) {
  try {
    commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();
  } catch {
    commit = "(알 수 없음: BANNS_COMMIT으로 넘긴다)";
  }
}
const since = now - hours * 3600000;
if (process.argv.includes("--aggregate")) console.log(JSON.stringify(aggregate(watches, since, now), null, 2));
else console.log(report(watches, { since, now, commit }));
