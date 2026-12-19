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
    let reply: [number, unknown] = [200, { text: "BTC 롱, 청산가까지 12%예요.", verified: true, actions: [] }];
    const seen = serve(() => reply);
    expect((await ask("내 포지션 어때?", ctx)).text).toBe("BTC 롱, 청산가까지 12%예요.");
    expect(JSON.parse(String(seen[0].init.body))).toEqual({ text: "내 포지션 어때?" });
    reply = [429, { error: "rate" }];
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
