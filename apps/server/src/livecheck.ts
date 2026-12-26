import twilio from "twilio";
import Anthropic from "@anthropic-ai/sdk";
import { distanceText } from "@banns/watch/engine";
import { MIN_TRADES } from "@banns/agent/habits";
import { Binance } from "./exchange";
import { CALL_MODEL } from "./intent";

/**
 * Checks the two outside accounts the pilot depends on, before a real night. Read-only: it places
 * no call, sends no text and no order, and prints no key, secret, balance or phone number in full.
 *
 *   npm run live:check -w @banns/server            (reads the variables below from the environment)
 *
 * Binance (optional): BINANCE_KEY, BINANCE_SECRET: the key the user will enter in the app.
 * Twilio (optional):  TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM: as in /etc/banns/server.env.
 *                     BANNS_PHONE_COUNTRIES (default +82): each must be open for voice calls on the account.
 * Server (optional):  WATCH_ORIGIN: the public HTTPS address; /healthz must answer.
 * Anthropic (optional): ANTHROPIC_API_KEY: the call model must be reachable with it.
 * Each line is PASS, FAIL or SKIP; the exit code is 1 if any line failed.
 */
const env = process.env;
let failed = false;
const line = (state: "PASS" | "FAIL" | "SKIP", what: string, note = "") => {
  if (state === "FAIL") failed = true;
  console.log(`${state.padEnd(4)}  ${what}${note ? ": " + note : ""}`);
};
const tail = (s: string) => "…" + s.slice(-4);

async function binance() {
  if (!env.BINANCE_KEY || !env.BINANCE_SECRET) return line("SKIP", "Binance", "set BINANCE_KEY and BINANCE_SECRET");
  const b = new Binance({ key: env.BINANCE_KEY, secret: env.BINANCE_SECRET });
  try {
    const ok = await b.readOnlyKey();
    line(
      ok ? "PASS" : "FAIL",
      "Binance key is read-only",
      ok ? "" : "turn off every trading, transfer and withdrawal right",
    );
    if (!ok) return;
    const ip = await b.vet().then(
      () => true,
      (e) => (e?.message === "binance_ip" ? false : undefined),
    );
    line(
      ip ? "PASS" : "FAIL",
      "Binance key is limited to trusted IPs",
      ip ? "" : "turn on 'Restrict access to trusted IPs only' and add this server's IP",
    );
  } catch {
    return line("FAIL", "Binance key", "Binance did not answer (wrong key, IP restriction, or region block)");
  }
  const o = await b.inspect();
  if (o === "unavailable" || o === "unsupported") line("FAIL", "BTCUSDT position read", o);
  else if (o === "closed")
    line("PASS", "BTCUSDT position read", "no open position (the watch has nothing to watch yet)");
  else line("PASS", "BTCUSDT position read", `${o.side}, ${distanceText(o)} to liquidation`);
  const t = await b.trades(30);
  if (typeof t === "string") line("FAIL", "BTCUSDT fills, 30 days", t);
  else line("PASS", "BTCUSDT fills, 30 days", `${t.length} closed trades (habits need ${MIN_TRADES})`);
}

async function phone() {
  const sid = env.TWILIO_ACCOUNT_SID,
    token = env.TWILIO_AUTH_TOKEN,
    from = env.TWILIO_FROM;
  if (!sid || !token || !from) return line("SKIP", "Twilio", "set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM");
  const client = twilio(sid, token, { timeout: 10000, autoRetry: false });
  try {
    const a = await client.api.v2010.accounts(sid).fetch();
    line(a.status === "active" ? "PASS" : "FAIL", "Twilio account active", a.status);
    // A trial account can call only verified numbers and plays a notice first: not a real pilot.
    line(a.type === "Full" ? "PASS" : "FAIL", "Twilio account is paid (not trial)", a.type);
  } catch {
    return line("FAIL", "Twilio account", "wrong SID or auth token");
  }
  const [n] = await client.incomingPhoneNumbers.list({ phoneNumber: from, limit: 1 }).catch(() => []);
  if (!n) return line("FAIL", "TWILIO_FROM " + tail(from), "not a number on this account");
  line(n.capabilities.voice ? "PASS" : "FAIL", "TWILIO_FROM " + tail(from) + " can call");
  // The phone check texts a code before a number is saved: without SMS no one can finish setup.
  line(n.capabilities.sms ? "PASS" : "FAIL", "TWILIO_FROM " + tail(from) + " can text");
  // Twilio refuses calls to a country that is off in Voice Geo Permissions, and says so only per call.
  for (const prefix of (env.BANNS_PHONE_COUNTRIES || "+82").split(",").map((c) => c.trim())) {
    const iso = ISO[prefix];
    if (!iso) {
      line("SKIP", "Voice calls to " + prefix, "check Voice Geo Permissions in the Twilio console");
      continue;
    }
    try {
      const c = await client.voice.v1.dialingPermissions.countries(iso).fetch();
      line(
        c.lowRiskNumbersEnabled ? "PASS" : "FAIL",
        `Voice calls to ${prefix} (${iso}) allowed`,
        c.lowRiskNumbersEnabled ? "" : "turn it on in Voice Geo Permissions",
      );
    } catch {
      line("FAIL", `Voice calls to ${prefix} (${iso})`, "Twilio did not answer the permission check");
    }
  }
}

/** Calling codes the pilot may use, as Twilio's Voice Geo Permissions name them. */
const ISO: Record<string, string> = {
  "+82": "KR",
  "+1": "US",
  "+81": "JP",
  "+65": "SG",
  "+44": "GB",
  "+852": "HK",
  "+886": "TW",
  "+61": "AU",
};

async function server() {
  const origin = env.WATCH_ORIGIN;
  if (!origin) return line("SKIP", "Server", "set WATCH_ORIGIN");
  // Twilio fetches the call script and opens the voice relay only over HTTPS and wss.
  if (!/^https:\/\//.test(origin)) return line("FAIL", "WATCH_ORIGIN is HTTPS", origin);
  line("PASS", "WATCH_ORIGIN is HTTPS");
  const r = await fetch(origin.replace(/\/$/, "") + "/healthz", { signal: AbortSignal.timeout(10000) }).catch(
    () => undefined,
  );
  if (!r) return line("FAIL", "/healthz", "no answer (server down, DNS, or firewall)");
  line(r.ok ? "PASS" : "FAIL", "/healthz", r.ok ? "" : `${r.status}: the watch reports itself unhealthy`);
}

async function anthropic() {
  if (!env.ANTHROPIC_API_KEY)
    return line("SKIP", "Anthropic", "set ANTHROPIC_API_KEY (calls fall back to local rules)");
  try {
    await new Anthropic({ timeout: 10000, maxRetries: 0 }).models.retrieve(CALL_MODEL);
    line("PASS", "Anthropic key reaches " + CALL_MODEL);
  } catch (e) {
    const status = (e as { status?: number }).status;
    line(
      "FAIL",
      "Anthropic",
      status === 401 ? "wrong key" : status === 404 ? CALL_MODEL + " not available" : "no answer",
    );
  }
}

await binance();
await phone();
await server();
await anthropic();
console.log(
  failed
    ? "\nSome checks failed."
    : "\nNothing failed. A real call is still only proven by a real call (docs/LIVE_CHECK.md).",
);
process.exit(failed ? 1 : 0);
