/**
 * Tiny API layer shared by the Vite dev server and the production server.
 *
 *   GET  /api/health                  -> { claude: boolean }
 *   POST /api/anthropic/v1/messages   -> forwarded to the Claude API with the server's key
 *
 * The browser never sees the API key. The proxy only forwards Messages API calls for
 * the configured model, caps max_tokens and rate-limits per IP, so a public demo cannot
 * be used as an open relay.
 */
const ALLOWED_MODELS = new Set(["claude-opus-5-5"]);
const MAX_TOKENS = 16000;
const WINDOW_MS = 10 * 60 * 1000;
const MAX_REQUESTS_PER_WINDOW = Number(process.env.BANNS_RATE_LIMIT || 60);

function json(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error("body too large"));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

export function createApiHandler(env = process.env) {
  const apiKey = env.ANTHROPIC_API_KEY;
  const hits = new Map();

  // Separate per-process ceiling, even when many visitors each stay below their own limit.
  const configured = Number(env.BANNS_KERNEL_DAILY_REQUESTS ?? 500);
  const dailyLimit = Number.isSafeInteger(configured) && configured >= 0 ? configured : 500;
  let day = 0, daily = 0;
  let cleanup = 0;
  const limited = (ip) => {
    const now = Date.now();
    if (now >= cleanup) {
      for (const [key, times] of hits) if (now - times.at(-1) >= WINDOW_MS) hits.delete(key);
      cleanup = now + 60000;
    }
    if (!hits.has(ip) && hits.size >= 10000) return true;
    const recent = (hits.get(ip) || []).filter((t) => now - t < WINDOW_MS);
    if (recent.length >= MAX_REQUESTS_PER_WINDOW) return true;
    recent.push(now);
    hits.set(ip, recent);
    return false;
  };

  /** Returns true if the request was handled. */
  return async function handle(req, res) {
    const url = new URL(req.url || "/", "http://localhost");
    if (url.pathname === "/api/health") {
      json(res, 200, { claude: Boolean(apiKey) });
      return true;
    }
    if (!url.pathname.startsWith("/api/anthropic/")) return false;

    const path = url.pathname.slice("/api/anthropic".length);
    if (req.method !== "POST" || path !== "/v1/messages") {
      json(res, 404, { type: "error", error: { type: "not_found_error", message: "Only POST /v1/messages is proxied." } });
      return true;
    }
    if (!apiKey) {
      json(res, 401, { type: "error", error: { type: "authentication_error", message: "ANTHROPIC_API_KEY is not set on the server." } });
      return true;
    }
    const ip = String((env.TRUST_PROXY === "1" && req.headers["x-forwarded-for"]) || req.socket.remoteAddress || "?").split(",")[0].trim();
    if (limited(ip)) {
      res.setHeader("retry-after", "60");
      json(res, 429, { type: "error", error: { type: "rate_limit_error", message: "Demo rate limit reached. Try again in a few minutes." } });
      return true;
    }

    let body;
    try {
      body = JSON.parse((await readBody(req, 2_000_000)).toString("utf8"));
    } catch {
      json(res, 400, { type: "error", error: { type: "invalid_request_error", message: "Invalid JSON body." } });
      return true;
    }
    if (!body || !ALLOWED_MODELS.has(body.model)) {
      json(res, 400, { type: "error", error: { type: "invalid_request_error", message: `Model ${body.model} is not allowed by this demo.` } });
      return true;
    }
    const today = Math.floor(Date.now() / 86400000);
    if (today !== day) { day = today; daily = 0; }
    if (daily >= dailyLimit) {
      json(res, 429, { type: "error", error: { type: "rate_limit_error", message: "Demo daily budget reached." } });
      return true;
    }
    daily++;
    body.max_tokens = Math.min(Number(body.max_tokens) || MAX_TOKENS, MAX_TOKENS);
    delete body.stream;

    const headers = {
      "content-type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": String(req.headers["anthropic-version"] || "2023-06-01"),
    };
    if (req.headers["anthropic-beta"]) headers["anthropic-beta"] = String(req.headers["anthropic-beta"]);

    try {
      const upstream = await fetch(`https://api.anthropic.com${path}${url.search}`, { method: "POST", headers, signal: AbortSignal.timeout(45000), body: JSON.stringify(body) });
      res.writeHead(upstream.status, { "content-type": upstream.headers.get("content-type") || "application/json" });
      res.end(Buffer.from(await upstream.arrayBuffer()));
    } catch (err) {
      json(res, 502, { type: "error", error: { type: "api_error", message: `Upstream error: ${err.message}` } });
    }
    return true;
  };
}
