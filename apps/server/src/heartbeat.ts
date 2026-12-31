/**
 * Pings an outside dead-man service (healthchecks.io, Better Stack, Cronitor...) while the server is
 * healthy. When the server hangs, crashes or loses its network, the pings stop and that service, not
 * this one, alerts the operator. A server that is up but unhealthy pings the `/fail` endpoint instead.
 */
export function heartbeat(url: string, check: () => Promise<boolean>, every = 60000, send: typeof fetch = fetch) {
  const u = new URL(url);
  if (u.protocol !== "https:") throw Error("BANNS_HEARTBEAT_URL must be https");
  const beat = async () => {
    const ok = await check().catch(() => false);
    try {
      await send(ok ? u : new URL(u.pathname.replace(/\/$/, "") + "/fail", u), {
        method: "POST",
        signal: AbortSignal.timeout(10000),
        body: ok ? "" : "unhealthy",
      });
    } catch {
      /* the outside service notices the missing ping */
    }
    return ok;
  };
  void beat();
  const timer = setInterval(() => void beat(), every);
  timer.unref();
  return { beat, stop: () => clearInterval(timer) };
}

/** Asks the server's own /healthz over HTTP, so a stuck request path counts as down too. */
export function selfCheck(port: number, host: string) {
  const at = "http://" + (host === "0.0.0.0" ? "127.0.0.1" : host) + ":" + port + "/healthz";
  return async () => (await fetch(at, { signal: AbortSignal.timeout(5000) })).ok;
}
