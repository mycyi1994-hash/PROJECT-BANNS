import { createServer, type IncomingMessage } from "node:http";
import { readFile } from "node:fs/promises";
import { timingSafeEqual } from "node:crypto";
import { extname, join } from "node:path";
import type { Carrier, Sms, Switchboard } from "./phone";
import type { WatchService } from "./service";
import type { Db, User } from "./db";
import type { Registry } from "./registry";
import { verifyJoin, type VaultOwner } from "./join";
import type { Chat } from "./chat";
import type { Scheduler } from "./scheduler";

async function body(req: IncomingMessage) {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of req) {
    if ((bytes += chunk.length) > 16384) throw Error("body");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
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
type Resolved = { service?: WatchService; user?: User; setup?: string[] };
type Router = {
  dist: string;
  origin: string;
  /** Who the bearer token belongs to. `undefined` = locked. */
  resolve(auth: string): Resolved | undefined;
  health(): boolean;
  status?(path: string, signature: string, body: Record<string, string>): boolean;
  account?: Accounts;
};
/** Multi-user parts: sign-up, the user's own settings, and the agent address they set on their vault. */
export type Accounts = {
  db: Db;
  registry: Registry;
  vaultOwner: VaultOwner;
  agentAddress?: (user: number) => string;
  /** The chat assistant. Absent when no Anthropic API key is configured. */
  chat?: Chat;
  /** Runs tasks and writes morning briefs. */
  scheduler?: Scheduler;
  /** Texts a code to a new number before it is saved. Set whenever the server places calls. */
  sms?: Sms;
  /** Country codes a number may start with, e.g. ["+82"]. Unset: any. */
  countries?: string[];
  now?: () => number;
};
const BRIEFS_ON_DEMAND = 3;
/** Per user and hour: settings changes (each rebuilds the user's exchange connection) and forwarded messages. */
export const SETTINGS_PER_HOUR = 10,
  INBOX_PER_HOUR = 30;
/** In-memory hourly counts per key; a restart resets them, the daily phone-check count lives in the database. */
function limiter(now: () => number) {
  const seen = new Map<string, number[]>();
  return (key: string, max: number) => {
    const at = now();
    const hits = (seen.get(key) ?? []).filter((t) => at - t < 3600000);
    if (hits.length >= max) throw Error("rate");
    seen.set(key, [...hits, at]);
  };
}

/** Single-owner server (the Night Watch pilot as it was): one service, one optional token. */
export function app(service: WatchService, dist: string, token: string, origin: string, carrier?: Carrier) {
  const server = serve({
    dist,
    origin,
    resolve: (auth) => (!token || matches(token, auth) ? { service } : undefined),
    health: () => service.available,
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
      const user = auth.startsWith("Bearer ") ? db.byToken(auth.slice(7)) : undefined;
      if (!user) return undefined;
      const setup = registry.missing(user);
      return { user, setup, service: setup.length ? undefined : registry.get(user.id) };
    },
    health: () => registry.available,
    status: board && ((path, sig, body) => board.status(path, sig, body)),
  });
  board?.bind(server);
  return server;
}

function serve(r: Router) {
  const { dist, origin } = r;
  const now = () => r.account?.now?.() ?? Date.now();
  const limit = limiter(now);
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
      if (path === "/healthz" && req.method === "GET") return json(r.health() ? 200 : 503, { ok: r.health() });
      if (path.startsWith("/night/status/") && req.method === "POST" && r.status) {
        const params = Object.fromEntries(new URLSearchParams(await body(req)));
        const ok = r.status(path, String(req.headers["x-twilio-signature"] ?? ""), params);
        return json(ok ? 200 : 403, { ok });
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
        if (a && path === "/api/join") {
          if (req.method !== "POST" || req.headers["content-type"] !== "application/json")
            return json(405, { error: "method" });
          const input = JSON.parse(await body(req));
          const lang = input.lang === "en" ? "en" : "ko";
          const tz =
            typeof input.tz === "string" && /^[A-Za-z_]+\/[A-Za-z_]+$/.test(input.tz) ? input.tz : "Asia/Seoul";
          if (typeof input.invite !== "string" || !a.db.inviteOpen(input.invite)) return json(403, { error: "invite" });
          const { owner, vault } = await verifyJoin(input, a.vaultOwner, a.now?.() ?? Date.now());
          const { user, token } = a.db.join(input.invite, owner, vault, lang, tz, a.now?.() ?? Date.now());
          return json(200, { token, me: me(user) });
        }
        const who = r.resolve(String(req.headers.authorization ?? ""));
        if (!who) return json(401, { error: "locked" });
        function me(user: User) {
          return {
            id: user.id,
            vault: user.vault,
            owner: user.owner,
            lang: user.lang,
            phone: user.phone ? user.phone.slice(-4) : undefined,
            binance: !!user.binance,
            agent: a?.agentAddress?.(user.id),
            missing: a!.registry.missing(user),
          };
        }
        if (a && who.user && path.startsWith("/api/me")) {
          const id = who.user.id;
          if (req.method === "GET" && path === "/api/me") return json(200, me(who.user));
          if (req.method !== "POST" || req.headers["content-type"] !== "application/json")
            return json(405, { error: "method" });
          limit("me:" + id, SETTINGS_PER_HOUR);
          const input = JSON.parse(await body(req));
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
          else if (path === "/api/me/binance") a.db.setBinance(id, String(input.key ?? ""), String(input.secret ?? ""));
          else if (path === "/api/me/forget") {
            a.registry.reload(id);
            a.db.forget(id);
            return json(200, { forgotten: true });
          } else return json(404, { error: "route" });
          // A new number or key takes effect on a fresh service, never mid-watch.
          a.registry.reload(id);
          return json(200, me(a.db.user(id)!));
        }
        if (a && who.user && path === "/api/chat") {
          if (req.method === "GET")
            return json(200, { messages: a.db.scope(who.user.id).history(50), ready: !!a.chat });
          if (req.method !== "POST" || req.headers["content-type"] !== "application/json")
            return json(405, { error: "method" });
          if (!a.chat) return json(503, { error: "chat" });
          const input = JSON.parse(await body(req));
          return json(200, await a.chat(who.user, String(input.text ?? "")));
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
                suggestions: (b.suggestions ?? []).map((x) => ({
                  id: x.id,
                  change: x.change,
                  text: x.text[who.user!.lang],
                })),
              })),
              tasks: scope.tasks().filter((t) => t.status === "scheduled"),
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
          limit("inbox:" + who.user.id, INBOX_PER_HOUR);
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
        else if (path === "/api/night/question")
          return json(200, { text: await service.question(input.text, input.id) });
        else return json(404, { error: "route" });
        return json(200, service.view);
      }
      if (req.method !== "GET" && req.method !== "HEAD") return json(405, { error: "method" });
      if (path === "/" && !url.searchParams.has("view")) {
        res.writeHead(302, {
          Location: "/?view=watch&server=1" + (url.searchParams.get("ref") === "nano" ? "&ref=nano" : ""),
        });
        return res.end();
      }
      const file = path === "/" ? "/index.html" : path;
      if (!/^\/(assets\/)?[A-Za-z0-9_.-]+$/.test(file) || !types[extname(file)]) return json(404, { error: "file" });
      const data = await readFile(join(dist, file)).catch(() => null);
      if (!data) return json(404, { error: "missing" });
      res.writeHead(200, { "Content-Type": types[extname(file)] });
      res.end(data);
    } catch (e) {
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
        "owner",
        "invite",
        "taken",
        "phone",
        "binance",
        "chat",
        "rate",
        "brief",
      ];
      json(reason === "rate" ? 429 : 400, { error: safe.includes(reason) ? reason : "request" });
    }
  });
}
