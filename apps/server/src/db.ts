import { prune as pruneWatch } from "@banns/watch/engine";
import type { Data } from "./store";
import { nextLocal } from "@banns/agent/clock";
import { DatabaseSync } from "node:sqlite";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  hkdfSync,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "node:crypto";

/**
 * One SQLite file with per-user tables. Every read and write below goes through a `Scope`,
 * which binds `user_id` into the SQL itself: there is no query here that can return another
 * user's rows. Deleting a user removes all their rows (foreign keys cascade).
 */
const schema = `
PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA secure_delete = ON; PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY AUTOINCREMENT, created INTEGER NOT NULL,
  owner TEXT NOT NULL UNIQUE, vault TEXT NOT NULL UNIQUE, lang TEXT NOT NULL, tz TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE, phone TEXT, binance TEXT);
CREATE TABLE IF NOT EXISTS passkeys(id_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS invites(code_hash TEXT PRIMARY KEY, created INTEGER NOT NULL, used_by INTEGER);
CREATE TABLE IF NOT EXISTS memories(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, body TEXT NOT NULL, source TEXT NOT NULL, created INTEGER NOT NULL, deleted INTEGER);
CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL, body TEXT NOT NULL, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS reflections(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created INTEGER NOT NULL, due INTEGER NOT NULL, reviewed INTEGER, body TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS reflections_user ON reflections(user_id, due);
CREATE TABLE IF NOT EXISTS tasks(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, args TEXT NOT NULL, status TEXT NOT NULL, next_at INTEGER);
CREATE TABLE IF NOT EXISTS watch(user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, payload TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS acks(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  incident INTEGER NOT NULL, at INTEGER NOT NULL, mark REAL, liq REAL, distance REAL);
CREATE TABLE IF NOT EXISTS actions(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tool TEXT NOT NULL, args TEXT NOT NULL, verdict TEXT NOT NULL, tx TEXT, result TEXT, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS briefs(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  at INTEGER NOT NULL, body TEXT NOT NULL, opened INTEGER);
CREATE TABLE IF NOT EXISTS calls(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  incident INTEGER NOT NULL, dialed INTEGER NOT NULL, connected INTEGER, ended INTEGER, result TEXT);
CREATE TABLE IF NOT EXISTS phone_checks(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  phone TEXT NOT NULL, code_hash TEXT NOT NULL, at INTEGER NOT NULL, tries INTEGER NOT NULL DEFAULT 0, done INTEGER);
CREATE INDEX IF NOT EXISTS phone_checks_user ON phone_checks(user_id, at);
CREATE TABLE IF NOT EXISTS usage(kind TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS usage_kind ON usage(kind, at); CREATE INDEX IF NOT EXISTS usage_user ON usage(user_id, kind, at);
CREATE INDEX IF NOT EXISTS memories_user ON memories(user_id); CREATE INDEX IF NOT EXISTS messages_user ON messages(user_id, at);
CREATE INDEX IF NOT EXISTS tasks_due ON tasks(status, next_at); CREATE INDEX IF NOT EXISTS actions_user ON actions(user_id, at);
CREATE INDEX IF NOT EXISTS calls_user ON calls(user_id, dialed); CREATE INDEX IF NOT EXISTS briefs_user ON briefs(user_id, at); CREATE INDEX IF NOT EXISTS acks_user ON acks(user_id, at);
`;
export const RETENTION_MS = 30 * 86400000;
/** Phone check: codes sent per user a day, how long a code lives, and wrong tries per code. */
export const PHONE_CHECKS_PER_DAY = 3;
const CODE_MS = 10 * 60000,
  CODE_TRIES = 5;
/** Forwarded messages kept per user; older ones are dropped as new ones come in. */
export const INBOX_KEEP = 100;
export const DEFAULT_BRIEF = "07:30";
/** A session token stops working after this long without use; signing in issues a new one. */
export const SESSION_MS = 30 * 86400000;
/** Per-kind allowances for `spend`: per user an hour and a day, and for all users together a day. */
/**
 * `reserve`: the first uses by each user in 24 hours that the server-wide `serverDay` cap does not
 * stop, so one busy night for some users cannot leave another user with no call at all.
 */
/** `gap`: at most one in this many milliseconds, per user. */
export type Allowance = { hour?: number; day?: number; serverDay?: number; reserve?: number; gap?: number };
/** The next time it is `hhmm` in Korea (UTC+9, no daylight saving). */
export const nextKst = (now: number, hhmm: string) => nextLocal(now, hhmm, "Asia/Seoul");
const hash = (s: string) => createHash("sha256").update(s).digest("hex");

const SEALED = "s1:";
/**
 * AES-256-GCM for phone numbers, exchange keys, conversation messages and memories. The key lives only
 * in BANNS_DATA_KEY; a copy of the database file alone reads as ciphertext for all of them.
 */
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
  /** Sealed text carries a prefix, so rows written before sealing (plain text) still read. */
  sealText(plain: string, user: number) {
    return SEALED + this.seal(plain, user);
  }
  openText(stored: string, user: number) {
    return stored.startsWith(SEALED) ? this.open(stored.slice(SEALED.length), user) : stored;
  }
  /** A key for something other than row values (backups), derived so the row key is never reused. */
  derive(purpose: string) {
    return Buffer.from(hkdfSync("sha256", this.key, Buffer.alloc(0), "banns:" + purpose, 32));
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
/** A stored brief: the text, who wrote it (Claude or the template), the facts and the suggestions. */
export type BriefBody = {
  kind: string;
  text: string;
  by: string;
  facts?: { market?: { symbol: string; price: number; changePct: number }[] };
  suggestions?: { id: string; change?: unknown; text: Record<string, string> }[];
};

export class Db {
  readonly sql: DatabaseSync;
  constructor(
    path: string,
    private sealer: Sealer,
  ) {
    this.sql = new DatabaseSync(path);
    this.sql.exec(schema);
    if (
      !this.sql
        .prepare("PRAGMA table_info(messages)")
        .all()
        .some((c) => c.name === "thread")
    )
      this.sql.exec("ALTER TABLE messages ADD COLUMN thread TEXT NOT NULL DEFAULT ''");
    // Added after the first pilot build: when each task last ran and how it went.
    const cols = this.sql
      .prepare("PRAGMA table_info(tasks)")
      .all()
      .map((c) => String(c.name));
    if (!cols.includes("last_at")) this.sql.exec("ALTER TABLE tasks ADD COLUMN last_at INTEGER");
    if (!cols.includes("last_result")) this.sql.exec("ALTER TABLE tasks ADD COLUMN last_result TEXT");
    // Added with session expiry: when the current token was issued. Older rows count from now.
    const userCols = this.sql
      .prepare("PRAGMA table_info(users)")
      .all()
      .map((c) => String(c.name));
    if (!userCols.includes("token_at")) {
      this.sql.exec("ALTER TABLE users ADD COLUMN token_at INTEGER");
      this.sql.prepare("UPDATE users SET token_at=?").run(Date.now());
    }
    const inviteCols = this.sql.prepare("PRAGMA table_info(invites)").all();
    if (!inviteCols.some((c) => c.name === "uses_left"))
      this.sql.exec("ALTER TABLE invites ADD COLUMN uses_left INTEGER");
    this.reseal();
  }
  /**
   * Rows written before sealing (plain text) are sealed on start, so "sealed at rest" holds for old
   * rows too. A value already carrying the prefix is left as it is.
   */
  private reseal() {
    for (const [table, col] of [
      ["messages", "body"],
      ["memories", "body"],
      ["briefs", "body"],
      ["actions", "args"],
    ] as const) {
      const rows = this.sql
        .prepare(`SELECT id, user_id, ${col} AS v FROM ${table} WHERE ${col}<>'' AND substr(${col},1,3)<>?`)
        .all(SEALED);
      const put = this.sql.prepare(`UPDATE ${table} SET ${col}=? WHERE id=?`);
      for (const r of rows) put.run(this.sealer.sealText(String(r.v), Number(r.user_id)), Number(r.id));
    }
  }
  /** The database answers a trivial query. */
  ping() {
    try {
      return this.sql.prepare("SELECT 1 AS one").get()?.one === 1;
    } catch {
      return false;
    }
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
  /** One invite for several people, each with an account of their own. Making a new one closes the last. */
  sharedInvite(uses: number, now = Date.now()) {
    if (!Number.isInteger(uses) || uses < 1 || uses > 500) throw Error("invite");
    this.closeShared();
    const code = this.invite(now);
    this.sql.prepare("UPDATE invites SET uses_left=? WHERE code_hash=?").run(uses, hash(code));
    return code;
  }
  /** Nobody new can join with a shared invite any more. Accounts already made with it stay. */
  closeShared() {
    this.sql.prepare("UPDATE invites SET uses_left=0 WHERE uses_left IS NOT NULL").run();
  }
  /** Watch-only identities live outside the address namespace. No route takes these keys: people join with a passkey. */
  watchAccount(key: unknown, now: number, signup?: { invite: string; lang: "ko" | "en"; tz: string }) {
    if (typeof key !== "string" || !/^bw_[0-9a-f]{64}$/.test(key)) throw Error("owner");
    const identity = "watch:" + hash(key);
    return signup
      ? this.join(signup.invite, identity, identity, signup.lang, signup.tz, now)
      : this.login(identity, identity, now);
  }
  /** An account that needs nothing but an invite. The session on this device is the only way in until a passkey is added. */
  guest(signup: { invite: string; lang: "ko" | "en"; tz: string }, now: number) {
    const identity = "watch:" + randomBytes(32).toString("hex");
    return this.join(signup.invite, identity, identity, signup.lang, signup.tz, now);
  }
  /** A way back in, on this device or another. The public key is stored, and its name only as a digest. */
  addPasskey(user: number, p: { id: string; key: string }, now: number) {
    this.sql
      .prepare("INSERT INTO passkeys(id_hash, user_id, key, created) VALUES(?,?,?,?)")
      .run(hash(p.id), user, p.key, now);
  }
  hasPasskey(user: number) {
    return !!this.sql.prepare("SELECT 1 FROM passkeys WHERE user_id=?").get(user);
  }
  passkey(id: unknown) {
    const row = typeof id === "string" && this.sql.prepare("SELECT key FROM passkeys WHERE id_hash=?").get(hash(id));
    return row ? String(row.key) : undefined;
  }
  /** Only after the passkey's signature was checked. */
  passkeyLogin(id: string, now: number) {
    const row = this.sql.prepare("SELECT user_id FROM passkeys WHERE id_hash=?").get(hash(id));
    if (!row) throw Error("passkey");
    return { user: this.user(Number(row.user_id))!, token: this.rotate(Number(row.user_id), now) };
  }
  inviteOpen(code: string) {
    const row = this.sql.prepare("SELECT used_by, uses_left FROM invites WHERE code_hash=?").get(hash(code));
    return !!row && row.used_by === null && row.uses_left !== 0;
  }
  /** Spends the invite and creates the user in one transaction. Returns the user and a session token. */
  join(code: string, owner: string, vault: string, lang: "ko" | "en", tz: string, now = Date.now()) {
    const token = randomBytes(32).toString("base64url");
    this.sql.exec("BEGIN IMMEDIATE");
    try {
      const spent = this.sql
        .prepare("UPDATE invites SET used_by=-1 WHERE code_hash=? AND used_by IS NULL AND uses_left IS NULL")
        .run(hash(code));
      const shared =
        spent.changes !== 1 &&
        this.sql.prepare("UPDATE invites SET uses_left=uses_left-1 WHERE code_hash=? AND uses_left>0").run(hash(code));
      if (shared && shared.changes !== 1) throw Error("invite");
      const taken = this.sql
        .prepare("SELECT 1 FROM users WHERE owner=? OR vault=?")
        .get(owner.toLowerCase(), vault.toLowerCase());
      if (taken) throw Error("taken");
      const r = this.sql
        .prepare("INSERT INTO users(created, owner, vault, lang, tz, token_hash, token_at) VALUES(?,?,?,?,?,?,?)")
        .run(now, owner.toLowerCase(), vault.toLowerCase(), lang, tz, hash(token), now);
      const id = Number(r.lastInsertRowid);
      this.sql.prepare("UPDATE invites SET used_by=? WHERE code_hash=? AND used_by=-1").run(id, hash(code));
      // Every user starts with a morning brief at 07:30 their time; they can move or cancel it in chat.
      this.sql
        .prepare("INSERT INTO tasks(user_id, kind, args, status, next_at) VALUES(?,?,?,?,?)")
        .run(
          id,
          "morning_brief",
          JSON.stringify({ at: DEFAULT_BRIEF }),
          "scheduled",
          nextLocal(now, DEFAULT_BRIEF, tz),
        );
      this.sql.exec("COMMIT");
      return { user: this.user(id)!, token };
    } catch (e) {
      this.sql.exec("ROLLBACK");
      throw e;
    }
  }
  /** The user a bearer token belongs to, or undefined. Tokens are stored hashed, and expire after SESSION_MS without use. */
  byToken(token: string, now = Date.now()) {
    if (!token || token.length > 128) return undefined;
    const row = this.sql.prepare("SELECT id, token_at FROM users WHERE token_hash=?").get(hash(token));
    if (!row || !(now - Number(row.token_at) < SESSION_MS)) return undefined;
    // A guest's session is the account itself: it must not run out while it is being used.
    if (now - Number(row.token_at) > 86400000)
      this.sql.prepare("UPDATE users SET token_at=? WHERE id=?").run(now, Number(row.id));
    return this.user(Number(row.id));
  }
  /**
   * A fresh session for an existing user, after a wallet signature proved `owner` still owns `vault`.
   * The previous token stops working: one session per user.
   */
  login(owner: string, vault: string, now = Date.now()) {
    const row = this.sql
      .prepare("SELECT id FROM users WHERE owner=? AND vault=?")
      .get(owner.toLowerCase(), vault.toLowerCase());
    if (!row) throw Error("owner");
    return { user: this.user(Number(row.id))!, token: this.rotate(Number(row.id), now) };
  }
  /** Ends the session: the current token stops working. Returns nothing a client could use. */
  logout(id: number, now = Date.now()) {
    this.rotate(id, now);
  }
  private rotate(id: number, now: number) {
    const token = randomBytes(32).toString("base64url");
    this.sql.prepare("UPDATE users SET token_hash=?, token_at=? WHERE id=?").run(hash(token), now, id);
    return token;
  }
  /**
   * Records one use of `kind` by `user`, or throws "rate" (recording nothing) if that would pass any
   * allowance. Kept in the database, so a restart does not hand out a fresh hour.
   */
  spend(kind: string, user: number, now: number, a: Allowance) {
    this.sql.exec("BEGIN IMMEDIATE");
    try {
      const count = (since: number, who?: number) =>
        Number(
          (who === undefined
            ? this.sql.prepare("SELECT COUNT(*) AS n FROM usage WHERE kind=? AND at>?").get(kind, since)
            : this.sql
                .prepare("SELECT COUNT(*) AS n FROM usage WHERE user_id=? AND kind=? AND at>?")
                .get(who, kind, since))!.n,
        );
      if (
        (a.gap !== undefined && count(now - a.gap, user) >= 1) ||
        (a.hour !== undefined && count(now - 3600000, user) >= a.hour) ||
        (a.day !== undefined && count(now - 86400000, user) >= a.day) ||
        (a.serverDay !== undefined &&
          count(now - 86400000) >= a.serverDay &&
          count(now - 86400000, user) >= (a.reserve ?? 0))
      )
        throw Error("rate");
      this.sql.prepare("INSERT INTO usage(kind, user_id, at) VALUES(?,?,?)").run(kind, user, now);
      this.sql.exec("COMMIT");
    } catch (e) {
      this.sql.exec("ROLLBACK");
      throw e;
    }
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
  setLang(id: number, lang: "ko" | "en") {
    this.sql.prepare("UPDATE users SET lang=? WHERE id=?").run(lang, id);
  }
  setPhone(id: number, phone: string) {
    if (!/^\+[1-9]\d{7,14}$/.test(phone)) throw Error("phone");
    this.sql.prepare("UPDATE users SET phone=? WHERE id=?").run(this.sealer.seal(phone, id), id);
  }
  /**
   * Starts a check of a number the user claims: returns a 6-digit code to text to it. The number is
   * saved only when the code comes back, so the server never calls a number its owner did not confirm.
   */
  phoneCheck(id: number, phone: string, now = Date.now()) {
    if (!/^\+[1-9]\d{7,14}$/.test(phone)) throw Error("phone");
    const sent = this.sql
      .prepare("SELECT COUNT(*) AS n FROM phone_checks WHERE user_id=? AND at>?")
      .get(id, now - 86400000);
    if (Number(sent?.n) >= PHONE_CHECKS_PER_DAY) throw Error("rate");
    const code = String(randomInt(0, 1000000)).padStart(6, "0");
    this.sql.prepare("UPDATE phone_checks SET done=? WHERE user_id=? AND done IS NULL").run(now, id);
    this.sql
      .prepare("INSERT INTO phone_checks(user_id, phone, code_hash, at) VALUES(?,?,?,?)")
      .run(id, this.sealer.seal(phone, id), hash(id + ":" + code), now);
    return code;
  }
  /** Saves the number of the user's latest open check if `code` matches. Five wrong tries end the check. */
  verifyPhone(id: number, code: string, now = Date.now()) {
    const r = this.sql
      .prepare(
        "SELECT id, phone, code_hash, at, tries FROM phone_checks WHERE user_id=? AND done IS NULL ORDER BY id DESC",
      )
      .get(id);
    if (!r || now - Number(r.at) > CODE_MS || Number(r.tries) >= CODE_TRIES) throw Error("code");
    const a = Buffer.from(hash(id + ":" + code)),
      b = Buffer.from(String(r.code_hash));
    if (!/^\d{6}$/.test(code) || !timingSafeEqual(a, b)) {
      this.sql.prepare("UPDATE phone_checks SET tries=tries+1 WHERE id=?").run(r.id as number);
      throw Error("code");
    }
    this.sql.exec("BEGIN IMMEDIATE");
    try {
      this.sql.prepare("UPDATE phone_checks SET done=? WHERE id=?").run(now, r.id as number);
      this.setPhone(id, this.sealer.open(String(r.phone), id));
      this.sql.exec("COMMIT");
    } catch (e) {
      this.sql.exec("ROLLBACK");
      throw e;
    }
  }
  setBinance(id: number, key: string, secret: string) {
    if (![key, secret].every((s) => /^[A-Za-z0-9]{16,128}$/.test(s))) throw Error("binance");
    this.sql
      .prepare("UPDATE users SET binance=? WHERE id=?")
      .run(this.sealer.seal(JSON.stringify({ key, secret }), id), id);
  }
  /** Scheduled tasks of every user that are due. Only the scheduler reads across users. */
  due(now: number) {
    return this.sql
      .prepare(
        "SELECT id, user_id, kind, args, next_at FROM tasks WHERE status='scheduled' AND next_at<=? ORDER BY next_at",
      )
      .all(now)
      .map((r) => ({
        id: Number(r.id),
        user: Number(r.user_id),
        kind: String(r.kind),
        args: JSON.parse(String(r.args)) as Record<string, unknown>,
        next: Number(r.next_at),
      }));
  }
  /** Takes a due task for one run. False if it was canceled or taken meanwhile. */
  claim(id: number) {
    return (
      this.sql.prepare("UPDATE tasks SET status='running' WHERE id=? AND status='scheduled'").run(id).changes === 1
    );
  }
  /** Ends a run: back to `scheduled` at `next`, or `done`/`failed` for good. A cancel during the run wins. */
  finish(id: number, at: number, result: string, next?: number, failed = false) {
    this.sql
      .prepare("UPDATE tasks SET status=?, next_at=?, last_at=?, last_result=? WHERE id=? AND status='running'")
      .run(next !== undefined ? "scheduled" : failed ? "failed" : "done", next ?? null, at, result.slice(0, 200), id);
  }
  /** After a crash, runs that never finished are tried again. */
  resumeTasks() {
    this.sql.prepare("UPDATE tasks SET status='scheduled' WHERE status='running'").run();
  }
  /** Removes the user and every row they own. */
  forget(id: number) {
    this.sql.prepare("DELETE FROM users WHERE id=?").run(id);
  }
  // Invalidate pending model responses on deletion. Only one process owns the database.
  private epochs = new Map<number, { chat: number; watch: number }>();
  scope(id: number) {
    if (!this.user(id)) throw Error("user");
    if (!this.epochs.has(id)) this.epochs.set(id, { chat: 0, watch: 0 });
    return new Scope(this.sql, id, this.sealer, this.epochs.get(id)!);
  }
  /** 30-day retention for conversation and call history. `actions` stay: they are the attack-test evidence. */
  prune(now = Date.now()) {
    const cut = now - RETENTION_MS;
    for (const row of this.sql.prepare("SELECT user_id,payload FROM watch").all()) {
      let d: Data;
      try {
        d = JSON.parse(String(row.payload));
        pruneWatch(d.book.state, now);
        if (d.lows) d.lows = d.lows.filter((l) => now - l.at < 3 * 86400000);
        d.calls = d.calls.filter((at) => now - at < 86400000);
      } catch {
        continue;
      } // Preserve unreadable rows for recovery.
      const payload = JSON.stringify(d);
      if (payload !== row.payload)
        this.sql.prepare("UPDATE watch SET payload=? WHERE user_id=?").run(payload, row.user_id);
    }
    this.sql.prepare("DELETE FROM messages WHERE at<?").run(cut);
    this.sql.prepare("DELETE FROM memories WHERE deleted IS NOT NULL AND deleted<?").run(cut);
    this.sql.prepare("DELETE FROM calls WHERE dialed<?").run(cut);
    this.sql.prepare("DELETE FROM acks WHERE at<?").run(cut);
    this.sql.prepare("DELETE FROM briefs WHERE at<?").run(cut);
    this.sql.prepare("DELETE FROM phone_checks WHERE at<?").run(now - 2 * 86400000);
    this.sql.prepare("DELETE FROM usage WHERE at<?").run(now - 2 * 86400000);
  }
}

/** Everything one user may read or write. `user_id` is fixed at construction. */
export class Scope {
  constructor(
    private sql: DatabaseSync,
    readonly user: number,
    private sealer: Sealer,
    readonly epochs: { chat: number; watch: number },
  ) {}
  clearChat(thread?: string) {
    this.epochs.chat++;
    this.sql
      .prepare("DELETE FROM messages WHERE user_id=? AND role IN ('user','assistant') AND (? IS NULL OR thread=?)")
      .run(this.user, thread ?? null, thread ?? null);
  }
  clearWatchHistory() {
    this.epochs.watch++;
    for (const table of ["calls", "acks", "briefs"])
      this.sql.prepare("DELETE FROM " + table + " WHERE user_id=?").run(this.user);
  }
  cancelKind(kind: string) {
    this.sql
      .prepare("UPDATE tasks SET status='canceled' WHERE user_id=? AND kind=? AND status IN ('scheduled','running')")
      .run(this.user, kind);
  }
  private seal(text: string) {
    return this.sealer.sealText(text, this.user);
  }
  private open<T extends Row>(rows: T[]): T[] {
    return rows.map((r) => ({ ...r, body: this.sealer.openText(String(r.body), this.user) }));
  }
  readWatch(): string | undefined {
    const r = this.sql.prepare("SELECT payload FROM watch WHERE user_id=?").get(this.user);
    return r ? String(r.payload) : undefined;
  }
  writeWatch(payload: string) {
    this.sql.prepare("INSERT OR REPLACE INTO watch(user_id, payload) VALUES(?,?)").run(this.user, payload);
  }
  reflections() {
    return this.open(
      this.sql
        .prepare(
          "SELECT id, created, due, reviewed, body FROM reflections WHERE user_id=? ORDER BY reviewed IS NOT NULL, due, id",
        )
        .all(this.user),
    ).map((row) => ({
      id: Number(row.id),
      created: Number(row.created),
      due: Number(row.due),
      reviewed: row.reviewed === null ? null : Number(row.reviewed),
      ...(JSON.parse(String(row.body)) as { thesis: string; test: string; outcome: string }),
    }));
  }
  planReflection(thesis: string, test: string, due: number, now: number) {
    if (Number(this.sql.prepare("SELECT COUNT(*) AS n FROM reflections WHERE user_id=?").get(this.user)!.n) >= 200)
      throw Error("rate");
    this.sql
      .prepare("INSERT INTO reflections(user_id,created,due,body) VALUES(?,?,?,?)")
      .run(this.user, now, due, this.seal(JSON.stringify({ thesis, test, outcome: "" })));
  }
  finishReflection(id: number, outcome: string, now: number) {
    const row = this.reflections().find((row) => row.id === id && row.reviewed === null);
    if (!row) return false;
    this.sql
      .prepare("UPDATE reflections SET body=?, reviewed=? WHERE user_id=? AND id=? AND reviewed IS NULL")
      .run(this.seal(JSON.stringify({ thesis: row.thesis, test: row.test, outcome })), now, this.user, id);
    return true;
  }
  deleteReflection(id: number) {
    return this.sql.prepare("DELETE FROM reflections WHERE user_id=? AND id=?").run(this.user, id).changes === 1;
  }
  remember(kind: string, body: string, source: string, now = Date.now()) {
    this.sql
      .prepare("INSERT INTO memories(user_id, kind, body, source, created) VALUES(?,?,?,?,?)")
      .run(this.user, kind, this.seal(body), source, now);
  }
  editMemory(id: number, body: string) {
    return (
      this.sql
        .prepare("UPDATE memories SET body=? WHERE user_id=? AND id=? AND deleted IS NULL")
        .run(this.seal(body), this.user, id).changes === 1
    );
  }
  memories() {
    return this.open(
      this.sql
        .prepare("SELECT id, kind, body, source, created FROM memories WHERE user_id=? AND deleted IS NULL ORDER BY id")
        .all(this.user),
    );
  }
  /** The words are erased at once; only the row (kind and times) stays until retention removes it. */
  forgetMemory(id: number, now = Date.now()) {
    return (
      this.sql
        .prepare("UPDATE memories SET deleted=?, body='' WHERE id=? AND user_id=? AND deleted IS NULL")
        .run(now, id, this.user).changes === 1
    );
  }
  /** "forwarded" rows are messages the user passed on from elsewhere: never the user's own words. */
  say(role: "user" | "assistant" | "forwarded", body: string, now = Date.now(), thread = "") {
    this.sql
      .prepare("INSERT INTO messages(user_id, role, body, at, thread) VALUES(?,?,?,?,?)")
      .run(this.user, role, this.seal(body), now, thread);
  }
  /** A message passed on from elsewhere. Only the newest INBOX_KEEP stay. */
  forward(body: string, now = Date.now()) {
    this.say("forwarded", body, now);
    this.sql
      .prepare(
        "DELETE FROM messages WHERE user_id=? AND role='forwarded' AND id NOT IN " +
          "(SELECT id FROM messages WHERE user_id=? AND role='forwarded' ORDER BY id DESC LIMIT ?)",
      )
      .run(this.user, this.user, INBOX_KEEP);
  }
  messages(limit = 50) {
    return this.open(
      this.sql
        .prepare("SELECT role, body, at FROM messages WHERE user_id=? ORDER BY id DESC LIMIT ?")
        .all(this.user, limit),
    ).reverse();
  }
  /** The conversation only, oldest first. */
  history(limit = 12, thread?: string) {
    return this.open(
      this.sql
        .prepare(
          "SELECT role, body, at, thread FROM messages WHERE user_id=? AND role IN ('user','assistant') AND (? IS NULL OR thread=?) ORDER BY id DESC LIMIT ?",
        )
        .all(this.user, thread ?? null, thread ?? null, limit),
    ).reverse() as unknown as { role: "user" | "assistant"; body: string; at: number; thread: string }[];
  }
  inbox(limit = 10) {
    return this.open(
      this.sql
        .prepare("SELECT body, at FROM messages WHERE user_id=? AND role='forwarded' ORDER BY id DESC LIMIT ?")
        .all(this.user, limit),
    ) as unknown as { body: string; at: number }[];
  }
  cancelTask(id: number) {
    return (
      this.sql
        .prepare("UPDATE tasks SET status='canceled' WHERE id=? AND user_id=? AND status IN ('scheduled','running')")
        .run(id, this.user).changes === 1
    );
  }
  /** A daily task replaces the same kind already scheduled, so there is one brief a day, not two. */
  replaceDaily(kind: string, args: unknown, nextAt: number) {
    this.sql
      .prepare("UPDATE tasks SET status='canceled' WHERE user_id=? AND kind=? AND status IN ('scheduled','running')")
      .run(this.user, kind);
    this.addTask(kind, args, nextAt);
  }
  addTask(kind: string, args: unknown, nextAt: number) {
    this.sql
      .prepare("INSERT INTO tasks(user_id, kind, args, status, next_at) VALUES(?,?,?,?,?)")
      .run(this.user, kind, JSON.stringify(args), "scheduled", nextAt);
  }
  tasks() {
    return this.sql
      .prepare("SELECT id, kind, args, status, next_at, last_at, last_result FROM tasks WHERE user_id=? ORDER BY id")
      .all(this.user);
  }
  addBrief(at: number, body: unknown) {
    return Number(
      // The brief quotes the owner's plans and closed trades, so it is sealed like the conversation.
      this.sql
        .prepare("INSERT INTO briefs(user_id, at, body) VALUES(?,?,?)")
        .run(this.user, at, this.seal(JSON.stringify(body))).lastInsertRowid,
    );
  }
  briefs(limit = 7) {
    return this.sql
      .prepare("SELECT id, at, body, opened FROM briefs WHERE user_id=? ORDER BY id DESC LIMIT ?")
      .all(this.user, limit)
      .map((r) => ({
        id: Number(r.id),
        at: Number(r.at),
        opened: r.opened === null ? undefined : Number(r.opened),
        ...(JSON.parse(this.sealer.openText(String(r.body), this.user)) as BriefBody),
      }));
  }
  /** The first time the owner opens a brief: the pilot's "brief read" measure. */
  openBrief(id: number, at: number) {
    return (
      this.sql.prepare("UPDATE briefs SET opened=? WHERE id=? AND user_id=? AND opened IS NULL").run(at, id, this.user)
        .changes === 1
    );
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
      .run(this.user, tool, this.seal(JSON.stringify(args)), verdict, tx ?? null, result ?? null, at);
  }
  /** Tool arguments can quote the owner ("remember: …"), so they are sealed; read back as JSON text. */
  actions() {
    return this.sql
      .prepare("SELECT tool, args, verdict, tx, result, at FROM actions WHERE user_id=? ORDER BY id")
      .all(this.user)
      .map((r) => ({ ...r, args: this.sealer.openText(String(r.args), this.user) }) as Row & { args: string });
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
