import twilio from "twilio";
import { distanceText } from "@banns/watch/engine";
import { Binance } from "./exchange";

/**
 * Checks the two outside accounts the pilot depends on, before a real night. Read-only: it places
 * no call, sends no text and no order, and prints no key, secret, balance or phone number in full.
 *
 *   npm run live:check -w @banns/server            (reads the variables below from the environment)
 *
 * Binance (optional): BINANCE_KEY, BINANCE_SECRET: the key the user will enter in the app.
 * Twilio (optional):  TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM: as in /etc/banns/server.env.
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
  else line("PASS", "BTCUSDT fills, 30 days", `${t.length} closed trades (habits need about 10)`);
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
}

await binance();
await phone();
console.log(
  failed
    ? "\nSome checks failed."
    : "\nNothing failed. A real call is still only proven by a real call (docs/LIVE_CHECK.md).",
);
process.exit(failed ? 1 : 0);
