import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { once } from "node:events";
import { request } from "node:http";
import { Db, Sealer } from "../src/db";
import { Registry } from "../src/registry";
import { multi } from "../src/http";

const ORIGIN = "https://b.example.com";
const b64 = (x: Buffer | string) => Buffer.from(x).toString("base64url");
type Twist = { origin?: string; host?: string; flags?: number; type?: string };

/** A phone: makes a passkey and signs with it the way a browser reports it. */
function phone(kind: "ec" | "rsa" = "ec") {
  const pair =
    kind === "ec"
      ? generateKeyPairSync("ec", { namedCurve: "prime256v1" })
      : generateKeyPairSync("rsa", { modulusLength: 2048 });
  const id = randomBytes(20);
  const client = (type: string, challenge: string, t: Twist) =>
    Buffer.from(JSON.stringify({ type: t.type ?? type, challenge, origin: t.origin ?? ORIGIN, crossOrigin: false }));
  const head = (flags: number, t: Twist) =>
    Buffer.concat([
      createHash("sha256")
        .update(t.host ?? "b.example.com")
        .digest(),
      Buffer.from([t.flags ?? flags, 0, 0, 0, 0]),
    ]);
  return {
    join(challenge: string, t: Twist = {}) {
      const device = Buffer.concat([
        head(0x45, t),
        Buffer.alloc(16),
        Buffer.from([0, id.length]),
        id,
        Buffer.alloc(77),
      ]);
      return {
        id: b64(id),
        key: b64(pair.publicKey.export({ format: "der", type: "spki" })),
        client: b64(client("webauthn.create", challenge, t)),
        device: b64(device),
      };
    },
    login(challenge: string, t: Twist = {}) {
      const c = client("webauthn.get", challenge, t),
        device = head(0x05, t);
      const signed = Buffer.concat([device, createHash("sha256").update(c).digest()]);
      return {
        id: b64(id),
        client: b64(c),
        device: b64(device),
        signature: b64(sign("sha256", signed, pair.privateKey)),
      };
    },
  };
}

test("a passkey opens an account and signs back in; nothing else does", async (t) => {
  const db = new Db(":memory:", new Sealer("ab".repeat(32)));
  const registry = new Registry(db, { mode: "demo" });
  let at = Date.now();
  const server = multi({ db, registry, vaultOwner: async () => "", now: () => at }, "/unused", ORIGIN);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
    registry.close();
    db.close();
  });
  const { port } = server.address() as { port: number };
  const post = (path: string, input: unknown) =>
    new Promise<any>((resolve, reject) => {
      const req = request(
        `http://127.0.0.1:${port}/api/passkey/${path}`,
        { method: "POST", headers: { host: "b.example.com", origin: ORIGIN, "content-type": "application/json" } },
        (res) => {
          let data = "";
          res.on("data", (c) => (data += c)).on("end", () => resolve(JSON.parse(data)));
        },
      );
      req.on("error", reject);
      req.end(JSON.stringify(input));
    });
  const start = async () => (await post("start", {})).challenge as string;

  const invite = db.invite(),
    mine = phone();
  assert.equal((await post("start", { invite: "nope-nope" })).error, "invite");
  const bad: Twist[] = [
    { origin: "https://evil.example" },
    { host: "evil.example" },
    { flags: 0x41 },
    { type: "webauthn.get" },
  ];
  for (const twist of bad)
    assert.equal((await post("join", { invite, ...mine.join(await start(), twist) })).error, "passkey");
  assert.ok(db.inviteOpen(invite), "a failed try does not use the invite up");
  const c = (await post("start", { invite })).challenge;
  const joined = await post("join", { invite, lang: "en", ...mine.join(c) });
  assert.equal(db.byToken(joined.token, at)?.lang, "en");
  assert.equal(joined.me.owner, "");
  assert.equal((await post("join", { invite, ...phone().join(await start()) })).error, "invite");

  const again = mine.login(await start());
  const back = await post("login", again);
  assert.equal(back.me.id, joined.me.id);
  assert.equal(db.byToken(joined.token, at), undefined, "one session at a time");
  assert.equal((await post("login", again)).error, "passkey", "a recorded sign-in cannot be played again");
  for (const twist of [...bad.slice(0, 3), { type: "webauthn.create" }])
    assert.equal((await post("login", mine.login(await start(), twist))).error, "passkey");
  const thief = { ...phone().login(await start()), id: mine.login("x").id };
  assert.equal((await post("login", thief)).error, "passkey", "another key cannot sign for this one");
  assert.equal((await post("login", phone().login(await start()))).error, "passkey");
  const old = await start();
  at += 6 * 60_000;
  assert.equal((await post("login", mine.login(old))).error, "passkey", "a challenge expires");

  const windows = phone("rsa"),
    second = db.invite();
  const other = await post("join", { invite: second, ...windows.join(await start()) });
  assert.notEqual(other.me.id, joined.me.id);
  assert.equal((await post("login", windows.login(await start()))).me.id, other.me.id);
  db.forget(other.me.id);
  assert.equal((await post("login", windows.login(await start()))).error, "passkey", "a deleted account is gone");
});
