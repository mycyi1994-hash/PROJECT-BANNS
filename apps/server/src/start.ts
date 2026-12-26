import { localVoice } from "./speech";
import { Visitors } from "./visitors";
import { fileURLToPath } from "node:url";
import { mkdirSync } from "node:fs";
import { app, multi } from "./http";
import { Db, Sealer } from "./db";
import { Registry } from "./registry";
import { Switchboard } from "./phone";
import { chainOwner } from "./join";
import { AgentKeys, assertTestnet } from "@banns/agent/keys";
import { Binance } from "./exchange";
import { WatchService } from "./service";
import { Store } from "./store";
import { CallBudget, Carrier, koreanVoice, sms } from "./phone";
import { notifier } from "./push";
import Anthropic from "@anthropic-ai/sdk";
import { classifier } from "./intent";
import { chat } from "./chat";
import { LiveVoice } from "./live";
import { Scheduler } from "./scheduler";
import { marketLines } from "./market";
import { heartbeat, selfCheck } from "./heartbeat";
import { purgeLater } from "./backup";
import { VaultClient } from "@banns/agent/chain";
import { pstn, simulated, type Mode } from "@banns/watch/engine";

process.umask(0o077);
const env = process.env;
const required = (k: string) => {
  const v = env[k]?.trim();
  if (!v) throw Error("Missing " + k);
  return v;
};
// Dedicated chat launch does not need exchange, call or wallet credentials.
const partner = process.argv.includes("--partner");
const local =
  partner && env.BANNS_LOCAL_PORT
    ? {
        port: Number(env.BANNS_LOCAL_PORT),
        model: env.BANNS_LOCAL_MODEL || "banns",
        token: env.BANNS_LOCAL_TOKEN,
      }
    : undefined;
if (partner) {
  if (!local) required("ANTHROPIC_API_KEY");
  if (local && (!Number.isInteger(local.port) || local.port < 1 || local.port > 65535))
    throw Error("Invalid local port");
  required("BANNS_DATA_KEY");
}
// The partner server reads a real, read-only exchange connection when the user adds one, and never a sample.
const mode = (partner ? "shadow" : (env.WATCH_MODE ?? "demo")) as Mode;
if (!["demo", "rehearsal", "shadow", "live"].includes(mode)) throw Error("Invalid watch mode");
const port = Number(partner ? env.BANNS_PARTNER_PORT || 8788 : (env.WATCH_PORT ?? 8787));
const origin =
  (partner ? env.BANNS_PARTNER_ORIGIN?.trim() || undefined : env.WATCH_ORIGIN) ?? "http://127.0.0.1:" + port;
const host = (partner ? undefined : env.WATCH_HOST) ?? "127.0.0.1";
const token = env.WATCH_TOKEN?.trim() ?? "";
if (!Number.isInteger(port) || port < 1 || port > 65535 || new URL(origin).origin !== origin)
  throw Error("Invalid watch origin or port");
const users = partner || env.WATCH_USERS === "on";
if (!users && (mode !== "demo" || host !== "127.0.0.1" || origin !== "http://127.0.0.1:" + port) && token.length < 32)
  throw Error("Set a private WATCH_TOKEN of at least 32 characters");
if (
  (host !== "127.0.0.1" || mode !== "demo") &&
  !origin.startsWith("https://") &&
  !["localhost", "127.0.0.1"].includes(new URL(origin).hostname)
)
  throw Error("HTTPS required");
if (pstn(mode) && env.WATCH_ALLOW_CALLS !== "yes") throw Error("Outbound calls are disabled");
const dir = partner
  ? process.env.BANNS_PARTNER_DIR || fileURLToPath(new URL("../data/partner/", import.meta.url))
  : env.WATCH_DATA_DIR || fileURLToPath(new URL("../data/", import.meta.url));
mkdirSync(dir, { recursive: true, mode: 0o700 });
const dist = fileURLToPath(new URL("../../assistant/dist/", import.meta.url));
const vapid = mode === "demo" ? undefined : env.VAPID_PUBLIC_KEY;
if (mode === "live" && !vapid) throw Error("Configure push before live mode");
// In-call questions the local rules cannot place go to a small Claude model, labels only.
// A hung model call must not hold a scheduler pass for the SDK's default ten minutes.
const anthropic = !local && env.ANTHROPIC_API_KEY ? new Anthropic({ timeout: 90_000, maxRetries: 1 }) : undefined;
const classify = pstn(mode) && anthropic ? classifier(anthropic) : undefined;
const push = vapid ? notifier(required("VAPID_SUBJECT"), vapid, required("VAPID_PRIVATE_KEY")) : undefined;
// An outside dead-man check: pinged every minute while /healthz is OK, so a dead server still gets noticed.
const pulse = () => env.BANNS_HEARTBEAT_URL && heartbeat(env.BANNS_HEARTBEAT_URL, selfCheck(port, host));
if (env.BANNS_HEARTBEAT_URL && new URL(env.BANNS_HEARTBEAT_URL).protocol !== "https:")
  throw Error("BANNS_HEARTBEAT_URL must be https");

if (users) {
  // Many users on one server: each brings their own vault, exchange key and phone number.
  const sealer = new Sealer(env.BANNS_DATA_KEY);
  const db = new Db(dir + "/banns.sqlite", sealer);
  // Watch accounts have no chain dependency. Wallet login checks chain 97 in chainOwner,
  // and a server holding an agent key must also check it before startup.
  const rpc = env.BANNS_RPC || "https://bsc-testnet.bnbchain.org";
  if (!partner && env.BANNS_AGENT_SEED) await assertTestnet(rpc);
  const keys =
    !partner && env.BANNS_AGENT_SEED ? new AgentKeys(env.BANNS_AGENT_SEED, env.BANNS_AGENT_NETWORK) : undefined;
  const twilioConfig = pstn(mode)
    ? {
        sid: required("TWILIO_ACCOUNT_SID"),
        token: required("TWILIO_AUTH_TOKEN"),
        from: required("TWILIO_FROM"),
        korean: koreanVoice(env),
      }
    : undefined;
  const board = twilioConfig ? new Switchboard() : undefined;
  const texter = twilioConfig && sms(twilioConfig);
  // One ceiling on calls in 24 hours for the whole server, counted in the database. Each user's
  // first call in 24 hours is kept back from it, so a busy night elsewhere cannot leave them uncalled.
  const budget = twilioConfig && new CallBudget(Number(env.BANNS_CALLS_PER_DAY || 50), Date.now, db, 1);
  const countries = (env.BANNS_PHONE_COUNTRIES || "+82").split(",").map((c) => c.trim());
  if (!countries.every((c) => /^\+[1-9]\d{0,3}$/.test(c))) throw Error("BANNS_PHONE_COUNTRIES: e.g. +82 or +82,+1");
  const registry = new Registry(
    db,
    {
      mode,
      feed: (u) =>
        new Binance({ key: u.binance!.key, secret: u.binance!.secret, ip: env.BANNS_REQUIRE_KEY_IP !== "no" }),
      text: texter && ((u) => (body) => texter(u.phone!, body)),
      carrier:
        twilioConfig && ((u) => new Carrier({ ...twilioConfig, to: u.phone!, origin }, undefined, budget?.for(u.id))),
      push,
      vapid,
      classify,
    },
    board,
  );
  // Night watches, morning briefs and applying owner-signed changes. Vault reads use each user's own key.
  const scheduler = new Scheduler({
    db,
    registry,
    vault: keys && ((u) => new VaultClient(u.vault, keys.account(u.id, 97), rpc)),
    client: anthropic,
    market: marketLines(),
    discussionOnly: partner,
  });
  const talk =
    (anthropic || local) &&
    chat({
      db,
      registry,
      client: anthropic,
      local,
      model: env.BANNS_CHAT_MODEL || undefined,
      discussionOnly: partner,
      keys,
      rpc,
      limits: { serverDay: Number(env.BANNS_CHAT_PER_DAY || 1000) },
    });
  // Live voice needs all three: the ElevenLabs key, the agent, and the secret that agent sends back.
  const live =
    talk && anthropic && env.ELEVENLABS_API_KEY && env.ELEVENLABS_AGENT_ID
      ? new LiveVoice({
          db,
          chat: talk,
          config: {
            key: env.ELEVENLABS_API_KEY,
            agent: env.ELEVENLABS_AGENT_ID,
            secret: required("BANNS_VOICE_SECRET"),
            minutes: Number(env.BANNS_VOICE_MINUTES || 30),
            voice: env.ELEVENLABS_VOICE_ID || undefined,
          },
        })
      : undefined;
  const server = multi(
    {
      db,
      registry,
      scheduler,
      vaultOwner: chainOwner(rpc),
      agentAddress: keys && ((id) => keys.address(id)),
      // A number is texted a code, and saved only when the code comes back, before it can be called.
      sms: texter,
      countries,
      purgeBackups: (id) => purgeLater(dir + "/backups", id),
      // A key with any trading, withdrawal or transfer right is refused when it is entered, and so is a
      // key usable from any IP (BANNS_REQUIRE_KEY_IP=no turns that off for a server with no fixed IP).
      checkKey: (key, secret) => new Binance({ key, secret }).vet(env.BANNS_REQUIRE_KEY_IP === "no"),
      serverIp: env.BANNS_SERVER_IP?.trim() || undefined,
      // The chat assistant needs the API key; each user's vault calls use their own derived key.
      localModel: !!local,
      voice: partner && env.BANNS_VOICE_DIR ? localVoice(env.BANNS_VOICE_DIR) : undefined,
      koreanTts: partner && env.BANNS_KOREAN_TTS === "on",
      live,
      chat: talk || undefined,
    },
    dist,
    origin,
    board,
  );
  server.listen(port, host, () => {
    registry.resume();
    scheduler.start();
    pulse();
    console.log("Banns assistant server [" + (local ? "local AI" : mode) + ", multi-user] " + origin);
    if (local && process.argv.includes("--local") && !db.users().length)
      console.log("First sign-in · 일회용 초대 코드", db.invite());
  });
  for (const signal of ["SIGINT", "SIGTERM"])
    process.once(signal, () => {
      scheduler.stop();
      registry.close();
      live?.close();
      server.close();
      db.close();
    });
} else {
  const key = simulated(mode) ? "" : required("BINANCE_KEY");
  const feed = key ? new Binance({ key, secret: required("BINANCE_SECRET") }) : undefined;
  const twilioConfig = pstn(mode)
    ? {
        sid: required("TWILIO_ACCOUNT_SID"),
        token: required("TWILIO_AUTH_TOKEN"),
        from: required("TWILIO_FROM"),
        korean: koreanVoice(env),
      }
    : undefined;
  const owner = twilioConfig ? required("WATCH_OWNER_PHONE") : "";
  const phone = twilioConfig ? new Carrier({ ...twilioConfig, to: owner, origin }) : undefined;
  const texter = twilioConfig && sms(twilioConfig);
  const store = new Store(dir + "/watch.sqlite", mode, [key, phone ? env.WATCH_OWNER_PHONE : "", vapid].join("|"));
  const service = new WatchService(store, {
    feed,
    phone,
    vapid,
    push,
    classify,
    text: texter && ((body) => texter(owner, body)),
  });
  // Demo mode only: each visiting browser gets its own watch in memory.
  const visitors = mode === "demo" ? new Visitors() : undefined;
  const server = app(service, dist, token, origin, phone, visitors);
  server.listen(port, host, () => {
    service.start();
    pulse();
    console.log("Banns [" + mode + "] " + origin);
  });
  for (const signal of ["SIGINT", "SIGTERM"])
    process.once(signal, () => {
      service.close();
      visitors?.close();
      server.close();
    });
}
