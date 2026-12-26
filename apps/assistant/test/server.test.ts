import { afterEach, describe, expect, it, vi } from "vitest";
import { getAddress } from "viem";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import * as server from "../../server/src/join";
import { call, joinMessage, loginMessage, logout, sessionToken, setSession } from "../src/server";
import { ask } from "../src/api";
import { parseRule } from "../src/demo";

type Seen = { url: string; init: RequestInit };
function serve(reply: (url: string, init: RequestInit) => [number, unknown]) {
  const seen: Seen[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    seen.push({ url, init });
    const [status, body] = reply(url, init);
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  });
  return seen;
}
afterEach(() => {
  vi.unstubAllGlobals();
  setSession(null);
});

describe("the texts the wallet signs", () => {
  const vault = getAddress("0x00000000000000000000000000000000000000aa");
  it("match the server's word for word, including the site line", async () => {
    const issued = "2026-12-19T00:00:00.000Z";
    expect(await joinMessage(vault, "invite-code-123", issued, "banns.example")).toBe(
      server.joinMessage(vault, "invite-code-123", issued, "banns.example"),
    );
    expect(loginMessage(vault, issued, "banns.example")).toBe(server.loginMessage(vault, issued, "banns.example"));
  });
  it("a signature made in the app passes the server's check, and only for the same site", async () => {
    const owner = privateKeyToAccount(generatePrivateKey());
    const issued = new Date().toISOString();
    const signature = await owner.signMessage({ message: loginMessage(vault, issued, "banns.example") });
    const x = { owner: owner.address, vault, issued, site: "banns.example", signature };
    const vaultOwner = async () => owner.address;
    await expect(server.verifyLogin(x, vaultOwner, Date.now(), ["banns.example"])).resolves.toMatchObject({ vault });
    await expect(server.verifyLogin(x, vaultOwner, Date.now(), ["other.example"])).rejects.toThrow("join");
  });
});

describe("the session", () => {
  it("sends the token, and forgets it when the server says it is no longer valid", async () => {
    setSession("tok-1");
    const seen = serve(() => [401, { error: "locked" }]);
    await expect(call("me")).rejects.toThrow("locked");
    expect(new Headers(seen[0].init.headers).get("authorization")).toBe("Bearer tok-1");
    expect(sessionToken()).toBeNull();
  });
  it("logout ends the session on the server, then here, even if the server is unreachable", async () => {
    setSession("tok-2");
    const seen = serve(() => [200, { loggedOut: true }]);
    await logout();
    expect(seen[0].url).toBe("/api/me/logout");
    expect(seen[0].init.method).toBe("POST");
    expect(sessionToken()).toBeNull();
    setSession("tok-3");
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("offline");
    });
    await logout();
    expect(sessionToken()).toBeNull();
  });
});

describe("chat", () => {
  const ctx = { store: {} as never, expert: false, name: "민지" };
  it("signed in, goes to the server and turns its errors into plain words", async () => {
    setSession("tok");
    const reply = { text: "볼게요. BTC 롱이에요.", verified: true, actions: [], offer: "종가를 본다" };
    const lines = [{ text: "볼게요. " }, { text: "BTC 롱이에요." }, { reply }].map((x) => "data: " + JSON.stringify(x) + "\n\n").join("");
    const bytes = new TextEncoder().encode(lines);
    const bodies: string[] = [];
    vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
      bodies.push(String(init.body));
      // Cut in the middle of a character: the network does not respect sentence or byte boundaries.
      return new Response(new ReadableStream({ start(c) { c.enqueue(bytes.slice(0, 17)); c.enqueue(bytes.slice(17)); c.close(); } }));
    });
    const parts: string[] = [];
    expect(await ask("내 포지션 어때?", { ...ctx, onText: (x) => parts.push(x) })).toMatchObject({ text: reply.text, offer: "종가를 본다" });
    expect(parts).toEqual(["볼게요. ", "BTC 롱이에요."]);
    expect(JSON.parse(bodies[0])).toEqual({ text: "내 포지션 어때?" });
    vi.stubGlobal("fetch", async () => new Response(bytes.slice(0, 40)));
    await expect(ask("끊기면?", ctx).then((r) => r.text)).resolves.toMatch(/아직 준비|not ready/);
    serve(() => [429, { error: "rate" }]);
    expect((await ask("또?", ctx)).text).toMatch(/잠시 뒤|in a little while/);
  });
});

describe("rules typed in plain words", () => {
  it("reads a leverage cap and a cool-down after a loss", () => {
    expect(parseRule("레버리지는 5배까지만")).not.toBeNull();
    expect(parseRule("손실 나면 30분 동안 주문 막아줘")).not.toBeNull();
  });
  it("ignores text that is not a rule", () => {
    expect(parseRule("오늘 날씨 어때")).toBeNull();
  });
});
