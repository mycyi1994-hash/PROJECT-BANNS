import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Db, Sealer } from "../src/db";
import { backup, purge, purgeLater, restore } from "../src/backup";
import { utimesSync } from "node:fs";

const addr = (n: number) => ("0x" + String(n).padStart(40, "0")) as `0x${string}`;

test("messages and memories are sealed at rest; a forgotten memory loses its words at once", () => {
  const dir = mkdtempSync(join(tmpdir(), "banns-seal-"));
  try {
    const db = new Db(join(dir, "banns.sqlite"), new Sealer("ab".repeat(32)));
    const u = db.join(db.invite(), addr(1), addr(11), "ko", "Asia/Seoul").user;
    const s = db.scope(u.id);
    s.say("user", "손절 기준은 92000");
    s.forward("친구가 보낸 링크");
    s.remember("decision", "레버리지 5배까지만", "user");
    assert.equal(s.history()[0].body, "손절 기준은 92000");
    assert.equal(s.inbox()[0].body, "친구가 보낸 링크");
    assert.equal(s.memories()[0].body, "레버리지 5배까지만");
    const raw = JSON.stringify(db.sql.prepare("SELECT body FROM messages UNION ALL SELECT body FROM memories").all());
    assert.doesNotMatch(raw, /손절|92000|링크|레버리지/);
    // A plain-text row from before sealing still reads.
    db.sql.prepare("INSERT INTO messages(user_id, role, body, at) VALUES(?,?,?,?)").run(u.id, "user", "예전 메시지", 9);
    assert.ok(s.messages().some((m) => m.body === "예전 메시지"));
    assert.equal(s.forgetMemory(Number(s.memories()[0].id)), true);
    assert.equal(db.sql.prepare("SELECT body FROM memories").get()!.body, "");
    // Briefs quote plans and tool arguments quote the owner: both sealed too.
    s.addBrief(10, { text: "계획: 93000 깨지면 정리", facts: {} });
    s.act("remember", { body: "물타기 금지" }, "failed", 11);
    assert.match(String(s.briefs()[0].text), /93000 깨지면/);
    assert.match(String(s.actions()[0].args), /물타기 금지/);
    assert.doesNotMatch(
      JSON.stringify(db.sql.prepare("SELECT body AS v FROM briefs UNION ALL SELECT args FROM actions").all()),
      /93000|물타기/,
    );
    db.close();
    // Opening the database again seals the plain-text row left from before.
    const again = new Db(join(dir, "banns.sqlite"), new Sealer("ab".repeat(32)));
    assert.doesNotMatch(JSON.stringify(again.sql.prepare("SELECT body FROM messages").all()), /예전 메시지/);
    assert.ok(
      again
        .scope(u.id)
        .messages()
        .some((m) => m.body === "예전 메시지"),
    );
    again.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("backups are encrypted, keep seven, restore with the key, and a deleted user is purged from all of them", () => {
  const dir = mkdtempSync(join(tmpdir(), "banns-backup-"));
  const sealer = new Sealer("cd".repeat(32));
  try {
    const path = join(dir, "banns.sqlite"),
      backups = join(dir, "backups");
    const db = new Db(path, sealer);
    const a = db.join(db.invite(), addr(1), addr(11), "ko", "Asia/Seoul").user;
    const b = db.join(db.invite(), addr(2), addr(12), "ko", "Asia/Seoul").user;
    db.setPhone(a.id, "+821012345678");
    db.scope(a.id).say("user", "A의 대화");
    db.scope(b.id).say("user", "B의 대화");
    // A plain copy from before encryption is removed by the next backup.
    mkdirSync(backups);
    writeFileSync(join(backups, "banns-20261130.sqlite"), "plain");
    for (let d = 1; d <= 9; d++) backup(path, backups, sealer, new Date(Date.UTC(2026, 11, d)));
    const files = readdirSync(backups);
    assert.equal(files.length, 7);
    assert.ok(files.every((f) => f.endsWith(".sqlite.enc")));
    const one = join(backups, files.sort().at(-1)!);
    assert.equal(readFileSync(one).subarray(0, 8).toString(), "BANNSBK1");
    assert.doesNotMatch(readFileSync(one).toString("latin1"), /CREATE TABLE|SQLite format/);
    assert.throws(() => restore(one, join(dir, "x.sqlite"), new Sealer("ef".repeat(32))));

    db.forget(a.id);
    assert.equal(purge(backups, a.id, sealer), 7);
    restore(one, join(dir, "restored.sqlite"), sealer);
    const r = new DatabaseSync(join(dir, "restored.sqlite"));
    assert.deepEqual(
      r
        .prepare("SELECT id FROM users")
        .all()
        .map((x) => Number(x.id)),
      [b.id],
    );
    assert.equal(Number(r.prepare("SELECT COUNT(*) AS n FROM messages WHERE user_id=?").get(a.id)!.n), 0);
    assert.equal(Number(r.prepare("SELECT COUNT(*) AS n FROM messages WHERE user_id=?").get(b.id)!.n), 1);
    r.close();
    db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
test("the server's purge runs in a child process and waits for a backup in progress", async () => {
  const dir = mkdtempSync(join(tmpdir(), "banns-purge-")),
    key = "cd".repeat(32),
    sealer = new Sealer(key);
  const before = process.env.BANNS_DATA_KEY;
  process.env.BANNS_DATA_KEY = key;
  try {
    const path = join(dir, "banns.sqlite"),
      backups = join(dir, "backups");
    const db = new Db(path, sealer);
    const a = db.join(db.invite(), addr(1), addr(11), "ko", "Asia/Seoul").user;
    backup(path, backups, sealer, new Date(Date.UTC(2026, 11, 1)));
    db.forget(a.id);
    // A lock left by a crashed run more than 30 minutes ago does not block it.
    writeFileSync(join(backups, ".lock"), "");
    utimesSync(join(backups, ".lock"), new Date(Date.now() - 3_600_000), new Date(Date.now() - 3_600_000));
    const started = Date.now();
    purgeLater(backups, a.id);
    // The server's event loop is free while the child works.
    assert.ok(Date.now() - started < 200);
    const one = join(backups, readdirSync(backups).find((f) => f.endsWith(".enc"))!);
    const users = () => {
      rmSync(join(dir, "restored.sqlite"), { force: true });
      restore(one, join(dir, "restored.sqlite"), sealer);
      const r = new DatabaseSync(join(dir, "restored.sqlite"));
      try {
        return Number(r.prepare("SELECT COUNT(*) AS n FROM users").get()!.n);
      } finally {
        r.close();
      }
    };
    let n = users();
    for (let i = 0; i < 200 && (n !== 0 || readdirSync(backups).includes(".lock")); i++) {
      await new Promise((r) => setTimeout(r, 100));
      try {
        n = users();
      } catch {}
    }
    assert.equal(n, 0);
    assert.ok(!readdirSync(backups).includes(".lock"));
    db.close();
  } finally {
    process.env.BANNS_DATA_KEY = before;
    rmSync(dir, { recursive: true, force: true });
  }
});
