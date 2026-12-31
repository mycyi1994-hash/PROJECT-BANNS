import { Passkeys } from "./passkey";
import { walletView } from "@banns/agent/walletview";
import { outcome } from "@banns/agent/act";
import type { Voice } from "./speech";
import { nextLocal } from "@banns/agent/clock";
import { Visitors } from "./visitors";
import { createServer, type IncomingMessage } from "node:http";
import { readFile } from "node:fs/promises";
import { createHash, timingSafeEqual } from "node:crypto";
import { extname, join } from "node:path";
import type { Carrier, Sms, Switchboard } from "./phone";
import type { WatchService } from "./service";
import type { Db, User } from "./db";
import type { Registry } from "./registry";
import { verifyJoin, verifyLogin, type VaultOwner } from "./join";
import type { Chat } from "./chat";
import type { LiveVoice } from "./live";
import type { Scheduler } from "./scheduler";

async function bytesOf(req: IncomingMessage, limit: number) {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of req) {
    if ((bytes += chunk.length) > limit) throw Error("body");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
async function body(req: IncomingMessage) {
  return (await bytesOf(req, 16384)).toString("utf8");
}
function matches(token: string, auth: string) {
  const a = Buffer.from("Bearer " + token),
    b = Buffer.from(auth);
  return a.length === b.length && timingSafeEqual(a, b);
}
const types: Record<string, string> = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".html": "text/html",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".json": "application/json",
};
export type Health = { ok: boolean; watches?: { total: number; degraded: number }; scheduler?: boolean };
type Resolved = { service?: WatchService; user?: User; setup?: string[] };
type Router = {
  dist: string;
  origin: string;
  /** Who the bearer token belongs to. `undefined` = locked. */
  resolve(auth: string, visitor?: string): Resolved | undefined;
  /** `ok` decides the status code; the rest is counts only, never user ids. */
  health(): Health;
  status?(path: string, signature: string, body: Record<string, string>): boolean;
  account?: Accounts;
};
/** Multi-user parts: sign-up, the user's own settings, and the agent address they set on their vault. */
export type Accounts = {
  db: Db;
  registry: Registry;
  vaultOwner: VaultOwner;
  agentAddress?: (user: number) => string;
  localModel?: boolean;
  voice?: Voice;
  koreanTts?: boolean;
  /** Live voice calls through ElevenLabs. */
  live?: LiveVoice;
  chat?: Chat;
  /** Runs tasks and writes morning briefs. */
  scheduler?: Scheduler;
  /** Texts a code to a new number before it is saved. Set whenever the server places calls. */
  sms?: Sms;
  /** Country codes a number may start with, e.g. ["+82"]. Unset: any. */
  countries?: string[];
  /** Resolves when a Binance key is read-only, before it is saved. Rejects a key with any trading or transfer right. */
  checkKey?: (key: string, secret: string) => Promise<void>;
  /** Shown to users so they can allowlist it on their Binance key. */
  serverIp?: string;
  /** Deletes a user who left from every stored backup as well. */
  purgeBackups?: (user: number) => void;
  now?: () => number;
};
const BRIEFS_ON_DEMAND = 3;
/**
 * Per user and hour: settings changes (each rebuilds the user's exchange connection) and forwarded
 * messages. Counted in the database (`Db.spend`), so a restart does not reset them.
 */
export const SETTINGS_PER_HOUR = 10,
  INBOX_PER_HOUR = 30;
/** Hosts the app talks to from the browser: the BSC public RPCs and Binance's public market data. */
const CONNECT = [
  "https://bsc-testnet.bnbchain.org",
  "https://bsc-testnet-rpc.publicnode.com",
  "https://bsc-dataseed.bnbchain.org",
  "https://bsc-testnet-dataseed.bnbchain.org",
  "https://data-api.binance.vision",
  // The testnet exchange is asked from the device: the wallet's keys are there and never come here.
  "https://fapi.asterdex-testnet.com",
  "wss://fstream.asterdex-testnet.com",
  "https://www.asterdex-testnet.com",
];
/** Where a live voice call connects. */
const VOICE = ["wss://api.elevenlabs.io", "https://api.elevenlabs.io"];
/**
 * Content-Security-Policy for an HTML page: its own inline boot scripts are allowed by hash and
 * nothing else inline is, so injected markup cannot run script or send data to another host.
 */
export function csp(html: string, live = false) {
  const hashes = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
    (m) => `'sha256-${createHash("sha256").update(m[1]).digest("base64")}'`,
  );
  return [
    "default-src 'self'",
    // The voice kit resamples in WebAssembly where a browser cannot record at the right rate itself.
    ["script-src 'self'", ...(live ? ["'wasm-unsafe-eval'"] : []), ...hashes].join(" "),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    ["connect-src 'self'", ...CONNECT, ...(live ? VOICE : [])].join(" "),
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/** Single-owner server (the Night Watch pilot as it was): one service, one optional token. */
export function app(
  service: WatchService,
  dist: string,
  token: string,
  origin: string,
  carrier?: Carrier,
  visitors?: Visitors,
) {
  const server = serve({
    dist,
    origin,
    // A demo shown to several people: each browser that sends a visitor id gets a watch of its own.
    resolve: (auth, visitor) =>
      !token || matches(token, auth) ? { service: (visitor && visitors?.get(visitor)) || service } : undefined,
    health: () => ({ ok: service.available }),
    status: carrier && ((path, sig, body) => carrier.status(path, sig, body)),
  });
  carrier?.bind(server, service);
  return server;
}

/** Multi-user server: every request is scoped to the user whose session token it carries. */
export function multi(account: Accounts, dist: string, origin: string, board?: Switchboard) {
  const { db, registry } = account;
  const server = serve({
    dist,
    origin,
    account,
    resolve(auth) {
      const user = auth.startsWith("Bearer ") ? db.byToken(auth.slice(7), account.now?.() ?? Date.now()) : undefined;
      if (!user) return undefined;
      const setup = registry.missing(user);
      return { user, setup, service: setup.length ? undefined : registry.get(user.id) };
    },
    // Only armed watches count. An idle account cannot conceal a complete outage.
    health: () => {
      const scheduler = account.scheduler ? account.scheduler.alive() : true,
        watches = registry.watches(),
        everyone = watches.total > 0 && watches.degraded === watches.total;
      return { ok: db.ping() && scheduler && !everyone, scheduler, watches };
    },
    status: board && ((path, sig, body) => board.status(path, sig, body)),
  });
  board?.bind(server);
  return server;
}

function serve(r: Router) {
  const { dist, origin } = r;
  const now = () => r.account?.now?.() ?? Date.now();
  const passkeys = new Passkeys();
  return createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Frame-Options", "DENY");
    function json(code: number, value: unknown) {
      res.writeHead(code, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(value));
    }
    try {
      const url = new URL(req.url ?? "/", origin),
        path = url.pathname;
      if (path === "/healthz" && req.method === "GET") {
        const h = r.health();
        return json(h.ok ? 200 : 503, h);
      }
      if (path.startsWith("/night/status/") && req.method === "POST" && r.status) {
        const params = Object.fromEntries(new URLSearchParams(await body(req)));
        const ok = r.status(path, String(req.headers["x-twilio-signature"] ?? ""), params);
        return json(ok ? 200 : 403, { ok });
      }
      if (path === "/v1/chat/completions" && r.account?.live) {
        // Asked by ElevenLabs' servers during a call, with the secret only they and this server hold.
        const live = r.account.live;
        if (!live.allows(String(req.headers.authorization ?? ""))) return json(401, { error: "locked" });
        if (req.method !== "POST") return json(405, { error: "method" });
        const input = JSON.parse((await bytesOf(req, 1_000_000)).toString("utf8"));
        const pending = new AbortController();
        res.once("close", () => {
          if (!res.writableEnded) pending.abort();
        });
        return await live.answer(input, res, pending.signal);
      }
      if (path.startsWith("/api/")) {
        const u = new URL(origin);
        const local = u.hostname === "127.0.0.1" || u.hostname === "localhost";
        const allowed = local ? [origin, "http://localhost:" + u.port, "http://127.0.0.1:" + u.port] : [origin];
        if (
          !allowed.some((x) => new URL(x).host === req.headers.host) ||
          (req.headers.origin && !allowed.includes(req.headers.origin)) ||
          (req.headers["sec-fetch-site"] && !["none", "same-origin"].includes(String(req.headers["sec-fetch-site"])))
        )
          return json(403, { error: "origin" });
        const a = r.account;
        const sites = allowed.map((x) => new URL(x).host);
        if (a && (path === "/api/guest" || path.startsWith("/api/passkey/"))) {
          if (req.method !== "POST" || req.headers["content-type"] !== "application/json")
            return json(405, { error: "method" });
          const input = JSON.parse(await body(req));
          if (path === "/api/guest") {
            if (typeof input.invite !== "string" || !a.db.inviteOpen(input.invite))
              return json(403, { error: "invite" });
            const lang = input.lang === "en" ? "en" : "ko";
            const { user, token } = a.db.guest({ invite: input.invite, lang, tz: "Asia/Seoul" }, now());
            return json(200, { token, me: me(user) });
          }
          if (path === "/api/passkey/start") return json(200, { challenge: passkeys.challenge(now()) });
          if (path === "/api/passkey/login") {
            const stored = a.db.passkey(input.id);
            if (!stored) throw Error("passkey");
            passkeys.confirm(input, stored, allowed, now());
            const { user, token } = a.db.passkeyLogin(input.id, now());
            return json(200, { token, me: me(user) });
          }
          return json(404, { error: "route" });
        }
        if (a && path === "/api/login") {
          if (req.method !== "POST" || req.headers["content-type"] !== "application/json")
            return json(405, { error: "method" });
          const { owner, vault } = await verifyLogin(JSON.parse(await body(req)), a.vaultOwner, now(), sites);
          const { user, token } = a.db.login(owner, vault, now());
          return json(200, { token, me: me(user) });
        }
        if (a && path === "/api/join") {
          if (req.method !== "POST" || req.headers["content-type"] !== "application/json")
            return json(405, { error: "method" });
          const input = JSON.parse(await body(req));
          const lang = input.lang === "en" ? "en" : "ko";
          const tz =
            typeof input.tz === "string" && /^[A-Za-z_]+\/[A-Za-z_]+$/.test(input.tz) ? input.tz : "Asia/Seoul";
          if (typeof input.invite !== "string" || !a.db.inviteOpen(input.invite)) return json(403, { error: "invite" });
          const { owner, vault } = await verifyJoin(input, a.vaultOwner, now(), sites);
          const { user, token } = a.db.join(input.invite, owner, vault, lang, tz, a.now?.() ?? Date.now());
          return json(200, { token, me: me(user) });
        }
        const who = r.resolve(String(req.headers.authorization ?? ""), String(req.headers["x-banns-visitor"] ?? ""));
        if (!who) return json(401, { error: "locked" });
        function me(user: User) {
          return {
            id: user.id,
            vault: user.vault.startsWith("watch:") ? "" : user.vault,
            owner: user.owner.startsWith("watch:") ? "" : user.owner,
            tz: user.tz,
            lang: user.lang,
            phone: user.phone ? user.phone.slice(-4) : undefined,
            binance: !!user.binance,
            passkey: !!a?.db.hasPasskey(user.id),
            serverIp: a?.serverIp,
            agent: user.vault.startsWith("watch:") ? undefined : a?.agentAddress?.(user.id),
            missing: a!.registry.missing(user),
          };
        }
        if (a && who.user && path.startsWith("/api/me")) {
          const id = who.user.id;
          const scope = a.db.scope(id);
          if (path === "/api/me/reflections") {
            if (req.method === "GET") return json(200, { items: scope.reflections() });
            if (req.method !== "POST" || req.headers["content-type"] !== "application/json")
              return json(405, { error: "method" });
            a.db.spend("reflections", id, now(), { hour: 60 });
            const input = JSON.parse(await body(req));
            const field = (v: unknown) => {
              if (typeof v !== "string" || !v.trim() || v.length > 400) throw Error("review");
              return v.trim();
            };
            if (input.action === "plan") {
              const at = now();
              if (![0, 10, 60, 1440, 10080].includes(input.minutes)) throw Error("review");
              scope.planReflection(field(input.thesis), field(input.test), at + input.minutes * 60000, at);
            } else if (Number.isSafeInteger(input.id) && input.action === "review") {
              if (!scope.finishReflection(input.id, field(input.outcome), now())) throw Error("review");
            } else if (Number.isSafeInteger(input.id) && input.action === "delete") {
              if (!scope.deleteReflection(input.id)) throw Error("review");
            } else throw Error("review");
            return json(200, { items: scope.reflections() });
          }
          if (req.method === "GET" && path === "/api/me/memories") return json(200, { memories: scope.memories() });
          if (req.method === "GET" && path === "/api/me") return json(200, me(who.user));
          if (req.method !== "POST" || req.headers["content-type"] !== "application/json")
            return json(405, { error: "method" });
          if (path === "/api/me/logout") {
            a.db.logout(id, now());
            return json(200, { loggedOut: true });
          }
          if (path === "/api/me/passkey") {
            a.db.spend("passkey", id, now(), { hour: 10 });
            a.db.addPasskey(id, passkeys.register(JSON.parse(await body(req)), allowed, now()), now());
            return json(200, me(who.user));
          }
          if (path === "/api/me/lang") {
            // Banns speaks and writes in the language the app is set to, not the one it was joined in.
            a.db.spend("lang", id, now(), { hour: 60 });
            const { lang } = JSON.parse(await body(req));
            if (lang !== "ko" && lang !== "en") throw Error("request");
            a.db.setLang(id, lang);
            return json(200, { lang });
          }
          a.db.spend("settings", id, now(), { hour: SETTINGS_PER_HOUR });
          const input = JSON.parse(await body(req));
          if (path === "/api/me/chats/clear") {
            if (input.thread !== undefined && (typeof input.thread !== "string" || !/^[\w-]{1,80}$/.test(input.thread)))
              throw Error("chat");
            scope.clearChat(input.thread);
            return json(200, { cleared: true });
          }
          if (path === "/api/me/memories/save") {
            const note = typeof input.body === "string" ? input.body.trim() : "";
            if (note.length < 2 || note.length > 300 || (input.id !== undefined && !Number.isSafeInteger(input.id)))
              throw Error("chat");
            if (input.id === undefined) scope.remember("decision", note, "user", now());
            else if (!scope.editMemory(input.id, note)) return json(404, { error: "memory" });
            return json(200, { memories: scope.memories() });
          }
          if (path === "/api/me/memories/delete")
            return json(200, { deleted: scope.forgetMemory(Number(input.id), now()) });
          if (path === "/api/me/briefing") {
            if (input.at === null) scope.cancelKind("morning_brief");
            else {
              if (typeof input.at !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.at)) throw Error("time");
              scope.replaceDaily("morning_brief", { at: input.at }, nextLocal(now(), input.at, who.user.tz));
            }
            return json(200, { at: input.at });
          }
          const checkIdle = () => {
            if (a.registry.get(id)?.active) throw Error("active");
          };
          if (path !== "/api/me/forget") checkIdle();
          if (path === "/api/me/phone") {
            const phone = String(input.phone ?? "");
            if (a.countries && !a.countries.some((c) => phone.startsWith(c))) throw Error("phone");
            if (a.sms) {
              // Saved only once the code texted to it comes back: see /api/me/phone/verify.
              const code = a.db.phoneCheck(id, phone, now());
              const text = who.user.lang === "en" ? "Banns code: " + code : "Banns 인증번호 " + code;
              await a.sms(phone, text).catch(() => {
                throw Error("phone");
              });
              return json(200, { ...me(who.user), verify: true });
            }
            a.db.setPhone(id, phone);
          } else if (path === "/api/me/phone/verify") a.db.verifyPhone(id, String(input.code ?? ""), now());
          else if (path === "/api/me/binance") {
            const key = String(input.key ?? ""),
              secret = String(input.secret ?? "");
            if (![key, secret].every((s) => /^[A-Za-z0-9]{16,128}$/.test(s))) throw Error("binance");
            // A key that can trade or move funds is refused here, not only later when it is used.
            if (a.checkKey)
              await a.checkKey(key, secret).catch((e) => {
                throw Error(e?.message === "binance_ip" ? "binance_ip" : "binance");
              });
            checkIdle(); // The owner could have armed while the exchange was checking permissions.
            a.db.setBinance(id, key, secret);
          } else if (path === "/api/me/forget") {
            a.registry.reload(id);
            a.db.forget(id);
            a.purgeBackups?.(id);
            return json(200, { forgotten: true });
          } else return json(404, { error: "route" });
          // A new number or key takes effect on a fresh service, never mid-watch.
          a.registry.connectionChanged(id);
          return json(200, me(a.db.user(id)!));
        }
        if (
          a?.live &&
          who.user &&
          ["/api/voice/open", "/api/voice/end", "/api/voice/wallet", "/api/voice/line", "/api/voice/did"].includes(path)
        ) {
          if (req.method !== "POST" || req.headers["content-type"] !== "application/json")
            return json(405, { error: "method" });
          const input = JSON.parse(await body(req));
          if (path.endsWith("/end")) return json(200, { ended: a.live.end(String(input.ticket ?? ""), who.user.id) });
          if (path.endsWith("/line")) {
            const sound = await a.live.line(who.user, input.text);
            res.writeHead(200, { "Content-Type": "audio/mpeg" });
            return res.end(sound);
          }
          const wallet = walletView(input.wallet, now());
          if (path.endsWith("/wallet"))
            return json(200, { live: a.live.wallet(String(input.ticket ?? ""), who.user.id, wallet) });
          if (path.endsWith("/did"))
            return json(200, { live: a.live.did(String(input.ticket ?? ""), who.user.id, outcome(input.did), wallet) });
          if (typeof input.thread !== "string" || !/^[\w-]{1,80}$/.test(input.thread)) throw Error("chat");
          return json(200, await a.live.open(who.user, input.thread, wallet));
        }
        if (a?.voice && who.user && (path === "/api/voice/listen" || path === "/api/voice/speak")) {
          const mode = path.endsWith("listen") ? "listen" : "speak";
          if (req.method !== "POST" || req.headers["content-type"] !== "application/octet-stream")
            return json(405, { error: "method" });
          if (mode === "speak" && !a.koreanTts) return json(404, { error: "voice" });
          a.db.spend("voice", who.user.id, now(), { hour: 120, day: 600 });
          const input = await bytesOf(req, mode === "listen" ? 960000 : 8000);
          const output = await a.voice(mode, input, url.searchParams.get("lang") === "en" ? "en" : "ko");
          if (mode === "listen") return json(200, { text: output.toString("utf8").trim().slice(0, 2000) });
          res.writeHead(200, { "Content-Type": "audio/wav" });
          return res.end(output);
        }
        if (a && who.user && path === "/api/chat") {
          if (req.method === "GET")
            return json(200, {
              messages: a.db.scope(who.user.id).history(200),
              ready: !!a.chat,
              ...(a.live ? { live: true, line: a.live.speaks } : {}),
              ...(a.localModel ? { local: true } : {}),
              ...(a.voice ? { voice: true, koreanTts: !!a.koreanTts } : {}),
            });
          if (req.method !== "POST" || req.headers["content-type"] !== "application/json")
            return json(405, { error: "method" });
          if (!a.chat) return json(503, { error: "chat" });
          const input = JSON.parse(await body(req));
          if (
            input.private ||
            (input.thread !== undefined && (typeof input.thread !== "string" || !/^[\w-]{1,80}$/.test(input.thread)))
          )
            throw Error("chat");
          const pending = new AbortController();
          res.once("close", () => {
            if (!res.writableEnded) pending.abort();
          });
          const text = String(input.text ?? "");
          const wallet = walletView(input.wallet, now());
          if (!String(req.headers.accept ?? "").includes("text/event-stream"))
            return json(200, await a.chat(who.user, text, input.thread, pending.signal, { wallet }));
          // Each sentence is sent once it has passed the checks; the last event is the whole reply.
          const event = (value: object) => {
            if (!res.headersSent)
              res.writeHead(200, { "Content-Type": "text/event-stream", "X-Accel-Buffering": "no" });
            res.write("data: " + JSON.stringify(value) + "\n\n");
          };
          try {
            event({
              reply: await a.chat(who.user, text, input.thread, pending.signal, {
                wallet,
                onText: (t) => event({ text: t }),
              }),
            });
          } catch (e) {
            if (!res.headersSent) throw e;
            event({ error: "chat" });
          }
          return res.end();
        }
        if (a && who.user && (path === "/api/brief" || path.startsWith("/api/brief/"))) {
          const scope = a.db.scope(who.user.id);
          const at = a.now?.() ?? Date.now();
          if (req.method === "GET" && path === "/api/brief")
            return json(200, {
              briefs: scope.briefs(7).map((b) => ({
                id: b.id,
                at: b.at,
                kind: b.kind,
                text: b.text,
                opened: b.opened,
                market: b.facts?.market?.map(({ symbol, price, changePct }) => ({ symbol, price, changePct })),
                suggestions: (b.suggestions ?? []).map((x) => ({
                  id: x.id,
                  change: x.change,
                  text: x.text[who.user!.lang],
                })),
              })),
              tasks: scope.tasks().filter((t) => t.status === "scheduled" || t.status === "running"),
            });
          if (req.method !== "POST" || req.headers["content-type"] !== "application/json")
            return json(405, { error: "method" });
          const input = JSON.parse(await body(req));
          if (path === "/api/brief/open") return json(200, { opened: scope.openBrief(Number(input.id), at) });
          if (path === "/api/brief/now") {
            // A brief on request, for checking push delivery: a few a day.
            if (!a.scheduler) return json(503, { error: "brief" });
            const today = scope.briefs(20).filter((b) => b.kind === "requested" && at - b.at < 86400000).length;
            if (today >= BRIEFS_ON_DEMAND) throw Error("rate");
            return json(200, { id: await a.scheduler.brief(who.user, "requested", at) });
          }
          return json(404, { error: "route" });
        }
        if (a && who.user && path === "/api/inbox") {
          if (req.method !== "POST" || req.headers["content-type"] !== "application/json")
            return json(405, { error: "method" });
          const input = JSON.parse(await body(req));
          const text = String(input.text ?? "");
          if (!text.trim() || text.length > 4000) throw Error("chat");
          a.db.spend("inbox", who.user.id, now(), { hour: INBOX_PER_HOUR });
          a.db.scope(who.user.id).forward(text, now());
          return json(200, { forwarded: true });
        }
        if (!path.startsWith("/api/night/")) return json(404, { error: "route" });
        const service = who.service;
        if (!service) return json(409, { error: "setup", missing: who.setup ?? [] });
        if (req.method === "GET" && path === "/api/night/state") return json(200, service.view);
        if (req.method !== "POST" || req.headers["content-type"] !== "application/json")
          return json(405, { error: "method" });
        const input = JSON.parse(await body(req));
        if (path === "/api/night/action") service.command(input);
        else if (path === "/api/night/inspect") await service.inspect();
        else if (path === "/api/night/push") await service.subscribe(input);
        else if (path === "/api/night/question") return json(200, { text: await service.ask(input.text, input.id) });
        else return json(404, { error: "route" });
        return json(200, service.view);
      }
      if (req.method !== "GET" && req.method !== "HEAD") return json(405, { error: "method" });
      if (path === "/" && !url.searchParams.has("view")) {
        // Passkeys belong to a name, never to a bare IP address.
        const named = r.account && req.headers.host?.startsWith("127.0.0.1:");
        res.writeHead(302, {
          Location:
            (named ? "http://localhost:" + new URL(origin).port : "") +
            "/?view=chat&server=1" +
            (url.searchParams.get("ref") === "nano" ? "&ref=nano" : ""),
        });
        return res.end();
      }
      const file = path === "/" ? "/index.html" : path;
      if (!/^\/(assets\/)?[A-Za-z0-9_.-]+$/.test(file) || !types[extname(file)]) return json(404, { error: "file" });
      let data = await readFile(join(dist, file)).catch(() => null);
      if (!data) return json(404, { error: "missing" });
      const head: Record<string, string> = { "Content-Type": types[extname(file)] };
      if (extname(file) === ".html") {
        data = Buffer.from(
          data.toString("utf8").replace(/<html\b/i, '<html data-server="1"' + (r.account ? ' data-multi="1"' : "")),
        );
        head["Cache-Control"] = "no-cache";
        head["Content-Security-Policy"] = csp(data.toString("utf8"), !!r.account?.live);
      }
      res.writeHead(200, head);
      res.end(data);
    } catch (e) {
      if (res.headersSent) return void res.end();
      const reason = e instanceof Error ? e.message : "";
      const safe = [
        "probe",
        "consent",
        "active",
        "policy",
        "call",
        "time",
        "mode",
        "code",
        "push",
        "sample",
        "proposal",
        "review",
        "incident",
        "score",
        "join",
        "signature",
        "passkey",
        "owner",
        "invite",
        "taken",
        "phone",
        "binance",
        "binance_ip",
        "chat",
        "voice",
        "rate",
        "brief",
      ];
      json(reason === "rate" ? 429 : 400, { error: safe.includes(reason) ? reason : "request" });
    }
  });
}
