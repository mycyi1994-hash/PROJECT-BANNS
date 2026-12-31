import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import type { PushSubscription } from "web-push";
import { create, type Session } from "@banns/watch/session";
import { prune, type Mode } from "@banns/watch/engine";
import type { Scope } from "./db";

/** `lows`: the closest reading to liquidation in each watched hour, for the morning brief. */
export type Data = { book: Session; push?: PushSubscription; calls: number[]; lows?: { pct: number; at: number }[] };
type Backend = { get(): string | undefined; put(payload: string): void; close(): void };

/** One user's watch state. Single-owner servers keep a file of their own; multi-user servers pass a `Scope`. */
export class Store {
  private backend: Backend;
  constructor(
    source: string | Pick<Scope, "readWatch" | "writeWatch">,
    private mode: Mode,
    account = "",
  ) {
    if (typeof source !== "string") {
      // Rows live in the shared database, which the server closes, not each user's store.
      this.backend = { get: () => source.readWatch(), put: (p) => source.writeWatch(p), close: () => {} };
      return;
    }
    const db = new DatabaseSync(source);
    db.exec(
      "PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS watches(owner TEXT PRIMARY KEY, payload TEXT NOT NULL)",
    );
    const owner = mode + "-" + createHash("sha256").update(account).digest("hex");
    this.backend = {
      get: () => {
        const item = db.prepare("SELECT payload FROM watches WHERE owner=?").get(owner);
        return item ? String(item.payload) : undefined;
      },
      put: (p) => db.prepare("INSERT OR REPLACE INTO watches(owner,payload) VALUES(?,?)").run(owner, p),
      close: () => db.close(),
    };
  }
  read(now = Date.now()): Data {
    const item = this.backend.get();
    if (!item) return { book: create(this.mode, now), calls: [] };
    const data = JSON.parse(item) as Data;
    // A row written under another mode (demo vs live) never leaks into this one.
    return data.book.state.mode === this.mode ? data : { book: create(this.mode, now), calls: [] };
  }
  commit(data: Data, now = Date.now()) {
    // A single atomic write also records call reservations before any external IO.
    const s = data.book.state;
    prune(s, Math.max(now, s.now));
    data.calls = data.calls.filter((at) => now - at < 86400000);
    if (data.lows) data.lows = data.lows.filter((l) => now - l.at < 3 * 86400000);
    this.backend.put(JSON.stringify(data));
  }
  close() {
    this.backend.close();
  }
}
