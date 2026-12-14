import { DatabaseSync } from "node:sqlite";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * One SQLite file, eight per-user tables. Every read and write below goes through a `Scope`,
 * which binds `user_id` into the SQL itself: there is no query here that can return another
 * user's rows. Deleting a user removes all their rows (foreign keys cascade).
 */
const schema = `
PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA secure_delete = ON; PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY AUTOINCREMENT, created INTEGER NOT NULL,
  owner TEXT NOT NULL UNIQUE, vault TEXT NOT NULL UNIQUE, lang TEXT NOT NULL, tz TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE, phone TEXT, binance TEXT);
CREATE TABLE IF NOT EXISTS invites(code_hash TEXT PRIMARY KEY, created INTEGER NOT NULL, used_by INTEGER);
CREATE TABLE IF NOT EXISTS memories(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, body TEXT NOT NULL, source TEXT NOT NULL, created INTEGER NOT NULL, deleted INTEGER);
CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL, body TEXT NOT NULL, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS tasks(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, args TEXT NOT NULL, status TEXT NOT NULL, next_at INTEGER);
CREATE TABLE IF NOT EXISTS watch(user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, payload TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS acks(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  incident INTEGER NOT NULL, at INTEGER NOT NULL, mark REAL, liq REAL, distance REAL);
CREATE TABLE IF NOT EXISTS actions(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tool TEXT NOT NULL, args TEXT NOT NULL, verdict TEXT NOT NULL, tx TEXT, result TEXT, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS calls(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  incident INTEGER NOT NULL, dialed INTEGER NOT NULL, connected INTEGER, ended INTEGER, result TEXT);
CREATE INDEX IF NOT EXISTS memories_user ON memories(user_id); CREATE INDEX IF NOT EXISTS messages_user ON messages(user_id, at);
CREATE INDEX IF NOT EXISTS tasks_due ON tasks(status, next_at); CREATE INDEX IF NOT EXISTS actions_user ON actions(user_id, at);
CREATE INDEX IF NOT EXISTS calls_user ON calls(user_id, dialed); CREATE INDEX IF NOT EXISTS acks_user ON acks(user_id, at);
`;
export const RETENTION_MS = 30 * 86400000;
const hash = (s: string) => createHash("sha256").update(s).digest("hex");

/** AES-256-GCM for phone numbers and exchange keys. The key lives only in BANNS_DATA_KEY. */
export class Sealer {
  private key: Buffer;
  constructor(hex: string | undefined) {
    if (!hex || !/^[0-9a-fA-F]{64}$/.test(hex)) throw Error("Set BANNS_DATA_KEY to 32 bytes of hex (64 characters)");
    this.key = Buffer.from(hex, "hex");
  }
  seal(plain: string, user: number) {
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", this.key, iv);
    c.setAAD(Buffer.from("user:" + user)); // a sealed value cannot be moved to another user's row
    const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64");
  }
  open(sealed: string, user: number) {
    const raw = Buffer.from(sealed, "base64");
    const d = createDecipheriv("aes-256-gcm", this.key, raw.subarray(0, 12));
    d.setAAD(Buffer.from("user:" + user));
    d.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8");
  }
}

export type User = {
  id: number;
  owner: string;
  vault: string;
  lang: "ko" | "en";
  tz: string;
  phone?: string;
  binance?: { key: string; secret: string };
};
type Row = Record<string, unknown>;

export class Db {
  readonly sql: DatabaseSync;
  constructor(
    path: string,
    private sealer: Sealer,
  ) {
    this.sql = new DatabaseSync(path);
    this.sql.exec(schema);
  }
  close() {
    this.sql.close();
  }
  /** A one-time invite. Only its hash is stored; the code is printed once to the operator. */
  invite(now = Date.now()) {
    const code = randomBytes(9).toString("base64url");
    this.sql.prepare("INSERT INTO invites(code_hash, created) VALUES(?, ?)").run(hash(code), now);
    return code;
  }
  inviteOpen(code: string) {
    const row = this.sql.prepare("SELECT used_by FROM invites WHERE code_hash=?").get(hash(code));
    return !!row && row.used_by === null;
  }
  /** Spends the invite and creates the user in one transaction. Returns the user and a session token. */
  join(code: string, owner: string, vault: string, lang: "ko" | "en", tz: string, now = Date.now()) {
    const token = randomBytes(32).toString("base64url");
    this.sql.exec("BEGIN IMMEDIATE");
    try {
      const spent = this.sql
        .prepare("UPDATE invites SET used_by=-1 WHERE code_hash=? AND used_by IS NULL")
        .run(hash(code));
      if (spent.changes !== 1) throw Error("invite");
      const taken = this.sql
        .prepare("SELECT 1 FROM users WHERE owner=? OR vault=?")
        .get(owner.toLowerCase(), vault.toLowerCase());
      if (taken) throw Error("taken");
      const r = this.sql
        .prepare("INSERT INTO users(created, owner, vault, lang, tz, token_hash) VALUES(?,?,?,?,?,?)")
        .run(now, owner.toLowerCase(), vault.toLowerCase(), lang, tz, hash(token));
      const id = Number(r.lastInsertRowid);
      this.sql.prepare("UPDATE invites SET used_by=? WHERE code_hash=?").run(id, hash(code));
      this.sql.exec("COMMIT");
      return { user: this.user(id)!, token };
    } catch (e) {
      this.sql.exec("ROLLBACK");
      throw e;
    }
  }
  /** The user a bearer token belongs to, or undefined. Tokens are stored hashed. */
  byToken(token: string) {
    if (!token || token.length > 128) return undefined;
    const row = this.sql.prepare("SELECT id FROM users WHERE token_hash=?").get(hash(token));
    return row ? this.user(Number(row.id)) : undefined;
  }
  user(id: number): User | undefined {
    const r = this.sql.prepare("SELECT * FROM users WHERE id=?").get(id) as Row | undefined;
    if (!r) return undefined;
    return {
      id,
      owner: String(r.owner),
      vault: String(r.vault),
      lang: r.lang === "en" ? "en" : "ko",
      tz: String(r.tz),
      phone: r.phone ? this.sealer.open(String(r.phone), id) : undefined,
      binance: r.binance ? JSON.parse(this.sealer.open(String(r.binance), id)) : undefined,
    };
  }
  users() {
    return this.sql
      .prepare("SELECT id FROM users ORDER BY id")
      .all()
      .map((r) => Number(r.id));
  }
  setPhone(id: number, phone: string) {
    if (!/^\+[1-9]\d{7,14}$/.test(phone)) throw Error("phone");
    this.sql.prepare("UPDATE users SET phone=? WHERE id=?").run(this.sealer.seal(phone, id), id);
  }
  setBinance(id: number, key: string, secret: string) {
    if (![key, secret].every((s) => /^[A-Za-z0-9]{16,128}$/.test(s))) throw Error("binance");
    this.sql
      .prepare("UPDATE users SET binance=? WHERE id=?")
      .run(this.sealer.seal(JSON.stringify({ key, secret }), id), id);
  }
  /** Removes the user and every row they own. */
  forget(id: number) {
    this.sql.prepare("DELETE FROM users WHERE id=?").run(id);
  }
  scope(id: number) {
    if (!this.user(id)) throw Error("user");
    return new Scope(this.sql, id);
  }
  /** 30-day retention for conversation and call history. `actions` stay: they are the attack-test evidence. */
  prune(now = Date.now()) {
    const cut = now - RETENTION_MS;
    this.sql.prepare("DELETE FROM messages WHERE at<?").run(cut);
    this.sql.prepare("DELETE FROM memories WHERE deleted IS NOT NULL AND deleted<?").run(cut);
    this.sql.prepare("DELETE FROM calls WHERE dialed<?").run(cut);
    this.sql.prepare("DELETE FROM acks WHERE at<?").run(cut);
  }
}

/** Everything one user may read or write. `user_id` is fixed at construction. */
export class Scope {
  constructor(
    private sql: DatabaseSync,
    readonly user: number,
  ) {}
  readWatch(): string | undefined {
    const r = this.sql.prepare("SELECT payload FROM watch WHERE user_id=?").get(this.user);
    return r ? String(r.payload) : undefined;
  }
  writeWatch(payload: string) {
    this.sql.prepare("INSERT OR REPLACE INTO watch(user_id, payload) VALUES(?,?)").run(this.user, payload);
  }
  remember(kind: string, body: string, source: string, now = Date.now()) {
    this.sql
      .prepare("INSERT INTO memories(user_id, kind, body, source, created) VALUES(?,?,?,?,?)")
      .run(this.user, kind, body, source, now);
  }
  memories() {
    return this.sql
      .prepare("SELECT id, kind, body, source, created FROM memories WHERE user_id=? AND deleted IS NULL ORDER BY id")
      .all(this.user);
  }
  forgetMemory(id: number, now = Date.now()) {
    return (
      this.sql.prepare("UPDATE memories SET deleted=? WHERE id=? AND user_id=?").run(now, id, this.user).changes === 1
    );
  }
  /** "forwarded" rows are messages the user passed on from elsewhere: never the user's own words. */
  say(role: "user" | "assistant" | "forwarded", body: string, now = Date.now()) {
    this.sql.prepare("INSERT INTO messages(user_id, role, body, at) VALUES(?,?,?,?)").run(this.user, role, body, now);
  }
  messages(limit = 50) {
    return this.sql
      .prepare("SELECT role, body, at FROM messages WHERE user_id=? ORDER BY id DESC LIMIT ?")
      .all(this.user, limit)
      .reverse();
  }
  /** The conversation only, oldest first. */
  history(limit = 12) {
    return this.sql
      .prepare(
        "SELECT role, body, at FROM messages WHERE user_id=? AND role IN ('user','assistant') ORDER BY id DESC LIMIT ?",
      )
      .all(this.user, limit)
      .reverse() as { role: "user" | "assistant"; body: string; at: number }[];
  }
  inbox(limit = 10) {
    return this.sql
      .prepare("SELECT body, at FROM messages WHERE user_id=? AND role='forwarded' ORDER BY id DESC LIMIT ?")
      .all(this.user, limit) as { body: string; at: number }[];
  }
  cancelTask(id: number) {
    return (
      this.sql
        .prepare("UPDATE tasks SET status='canceled' WHERE id=? AND user_id=? AND status='scheduled'")
        .run(id, this.user).changes === 1
    );
  }
  addTask(kind: string, args: unknown, nextAt: number) {
    this.sql
      .prepare("INSERT INTO tasks(user_id, kind, args, status, next_at) VALUES(?,?,?,?,?)")
      .run(this.user, kind, JSON.stringify(args), "scheduled", nextAt);
  }
  tasks() {
    return this.sql
      .prepare("SELECT id, kind, args, status, next_at FROM tasks WHERE user_id=? ORDER BY id")
      .all(this.user);
  }
  ack(incident: number, at: number, mark?: number, liq?: number, distance?: number) {
    this.sql
      .prepare("INSERT INTO acks(user_id, incident, at, mark, liq, distance) VALUES(?,?,?,?,?,?)")
      .run(this.user, incident, at, mark ?? null, liq ?? null, distance ?? null);
  }
  acks() {
    return this.sql
      .prepare("SELECT incident, at, mark, liq, distance FROM acks WHERE user_id=? ORDER BY id")
      .all(this.user);
  }
  act(tool: string, args: unknown, verdict: string, at: number, tx?: string, result?: string) {
    this.sql
      .prepare("INSERT INTO actions(user_id, tool, args, verdict, tx, result, at) VALUES(?,?,?,?,?,?,?)")
      .run(this.user, tool, JSON.stringify(args), verdict, tx ?? null, result ?? null, at);
  }
  actions() {
    return this.sql
      .prepare("SELECT tool, args, verdict, tx, result, at FROM actions WHERE user_id=? ORDER BY id")
      .all(this.user);
  }
  /** Call history, written as the watch dials and calls end. */
  dialed(incident: number, at: number) {
    this.sql.prepare("INSERT INTO calls(user_id, incident, dialed) VALUES(?,?,?)").run(this.user, incident, at);
  }
  callEvent(incident: number, field: "connected" | "ended", at: number, result?: string) {
    const sql =
      field === "connected"
        ? "UPDATE calls SET connected=? WHERE id=(SELECT MAX(id) FROM calls WHERE user_id=? AND incident=?)"
        : "UPDATE calls SET ended=?, result=? WHERE id=(SELECT MAX(id) FROM calls WHERE user_id=? AND incident=?)";
    if (field === "connected") this.sql.prepare(sql).run(at, this.user, incident);
    else this.sql.prepare(sql).run(at, result ?? null, this.user, incident);
  }
  calls() {
    return this.sql
      .prepare("SELECT incident, dialed, connected, ended, result FROM calls WHERE user_id=? ORDER BY id")
      .all(this.user);
  }
}
