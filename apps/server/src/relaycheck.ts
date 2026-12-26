import { once } from "node:events";
import twilio from "twilio";
import { WebSocket } from "ws";
import { Carrier } from "./phone";
import { Store } from "./store";
import { WatchService } from "./service";
import { app } from "./http";

/**
 * Proves the public address carries what Twilio needs, without a Twilio account or a real call:
 * HTTPS to /healthz, then a signed wss:// relay socket that must reach the server and open a call.
 * Run it with the tunnel (or VPS proxy) forwarding WATCH_ORIGIN to 127.0.0.1:WATCH_PORT.
 * It runs its own throwaway server on that port, so the real server must not be running yet:
 * tunnel → relay:check (3 × PASS, then it exits) → real server → Twilio call.
 */
const origin = process.env.WATCH_ORIGIN ?? "";
const port = Number(process.env.WATCH_PORT ?? 8787);
if (!origin.startsWith("https://")) throw Error("Set WATCH_ORIGIN to the public https address");
const token = "relay-check",
  sid = "AC" + "0".repeat(32),
  callSid = "CA" + "0".repeat(32);
let xml = "";
const carrier = new Carrier(
  { token, sid, origin, to: "+12025550100", from: "+12025550101" },
  {
    async create(o) {
      xml = String(o.twiml);
      return { sid: callSid };
    },
    async end() {},
  },
);
const service = new WatchService(new Store(":memory:", "rehearsal", "relay-check"), { phone: carrier });
const server = app(service, "/unused", "x".repeat(32), origin, carrier);
server.listen(port, "127.0.0.1");
try {
  await once(server, "listening");
} catch (e) {
  if ((e as NodeJS.ErrnoException).code !== "EADDRINUSE") throw e;
  console.log("FAIL port " + port + " is already in use. Stop the running server, run relay:check, then start it.");
  service.close();
  process.exit(1);
}
const step = (ok: boolean, what: string) => {
  console.log((ok ? "PASS " : "FAIL ") + what);
  if (!ok) process.exitCode = 1;
  return ok;
};
try {
  const health = await fetch(origin + "/healthz").catch(() => undefined);
  if (step(health?.status === 200, "HTTPS " + origin + "/healthz")) {
    service.command({ type: "arm", end: "07:00", threshold: 3, delay: 15, arm: "dialog", lang: "en", consent: true, backup: true });
    await new Promise((r) => setTimeout(r, 50));
    service.command({ type: "simulate", side: "LONG", mark: 100000, liq: 99500, status: "ok" });
    for (let i = 0; i < 50 && !xml; i++) await new Promise((r) => setTimeout(r, 20));
    const path = xml.match(/url="wss:\/\/[^/]+([^"]+)"/)?.[1] ?? "";
    const url = origin.replace(/^https:/, "wss:") + path;
    const ws = new WebSocket(url, {
      headers: { "x-twilio-signature": twilio.getExpectedTwilioSignature(token, origin + path, {}) },
    });
    const opened = await Promise.race([
      once(ws, "open").then(() => true),
      once(ws, "error").then(() => false),
      new Promise<boolean>((r) => setTimeout(() => r(false), 8000)),
    ]);
    if (step(opened, "WSS relay socket " + url.replace(/[0-9a-f]{48}$/, "…"))) {
      ws.send(JSON.stringify({ type: "setup", callSid, accountSid: sid }));
      for (let i = 0; i < 100 && service.view.call?.stage !== "verify"; i++)
        await new Promise((r) => setTimeout(r, 30));
      step(service.view.call?.stage === "verify", "Relay setup reached the server and opened the call");
      ws.terminate();
    }
  }
} finally {
  service.close();
  server.close();
}
