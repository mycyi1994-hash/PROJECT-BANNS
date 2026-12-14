import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import type { PushSubscription } from "web-push";
import { create, type Session } from "@banns/watch/session";
import { prune, type Mode } from "@banns/watch/engine";

export type Data = { book: Session; push?: PushSubscription; calls: number[] };
export class Store {
  private db: DatabaseSync;
  private owner: string;
  constructor(
    path: string,
    private mode: Mode,
    account: string,
  ) {
    this.db = new DatabaseSync(path);
    this.db.exec(
      "PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS watches(owner TEXT PRIMARY KEY, payload TEXT NOT NULL)",
    );
    this.owner = mode + "-" + createHash("sha256").update(account).digest("hex");
  }
  read(now = Date.now()): Data {
    const item = this.db.prepare("SELECT payload FROM watches WHERE owner=?").get(this.owner);
    if (!item) return { book: create(this.mode, now), calls: [] };
    return JSON.parse(String(item.payload));
  }
  commit(data: Data, now = Date.now()) {
    // A single atomic write also records call reservations before any external IO.
    const s = data.book.state;
    prune(s, Math.max(now, s.now));
    data.calls = data.calls.filter((at) => now - at < 86400000);
    this.db.prepare("INSERT OR REPLACE INTO watches(owner,payload) VALUES(?,?)").run(this.owner, JSON.stringify(data));
  }
  close() {
    this.db.close();
  }
}
