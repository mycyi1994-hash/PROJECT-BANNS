import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Db, Sealer } from "../src/db";
import { backup, purge, restore } from "../src/backup";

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
    db.close();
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
