import { createServer, type IncomingMessage } from "node:http";
import { readFile } from "node:fs/promises";
import { timingSafeEqual } from "node:crypto";
import { extname, join } from "node:path";
import type { Carrier } from "./phone";
import type { WatchService } from "./service";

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
export function app(service: WatchService, dist: string, token: string, origin: string, carrier?: Carrier) {
  const server = createServer(async (req, res) => {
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
      if (path === "/healthz" && req.method === "GET")
        return json(service.available ? 200 : 503, { ok: service.available });
      if (path.startsWith("/night/status/") && req.method === "POST" && carrier) {
        const params = Object.fromEntries(new URLSearchParams(await body(req)));
        const ok = carrier.status(path, String(req.headers["x-twilio-signature"] ?? ""), params);
        return json(ok ? 200 : 403, { ok });
      }
      if (path.startsWith("/api/night/")) {
        const u = new URL(origin);
        const local = u.hostname === "127.0.0.1" || u.hostname === "localhost";
        const allowed = local ? [origin, "http://localhost:" + u.port, "http://127.0.0.1:" + u.port] : [origin];
        if (
          !allowed.some((x) => new URL(x).host === req.headers.host) ||
          (req.headers.origin && !allowed.includes(req.headers.origin)) ||
          (req.headers["sec-fetch-site"] && !["none", "same-origin"].includes(String(req.headers["sec-fetch-site"])))
        )
          return json(403, { error: "origin" });
        if (token && !matches(token, req.headers.authorization ?? "")) return json(401, { error: "locked" });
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
      ];
      json(400, { error: safe.includes(reason) ? reason : "request" });
    }
  });
  carrier?.bind(server, service);
  return server;
}
