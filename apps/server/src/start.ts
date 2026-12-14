import { fileURLToPath } from "node:url";
import { mkdirSync } from "node:fs";
import { app } from "./http";
import { Binance } from "./exchange";
import { WatchService } from "./service";
import { Store } from "./store";
import { Carrier } from "./phone";
import { notifier } from "./push";
import { pstn, simulated, type Mode } from "@banns/watch/engine";

process.umask(0o077);
const env = process.env;
const required = (k: string) => {
  const v = env[k]?.trim();
  if (!v) throw Error("Missing " + k);
  return v;
};
const mode = (env.WATCH_MODE ?? "demo") as Mode;
if (!["demo", "rehearsal", "shadow", "live"].includes(mode)) throw Error("Invalid watch mode");
const port = Number(env.WATCH_PORT ?? 8787);
const origin = env.WATCH_ORIGIN ?? "http://127.0.0.1:" + port;
const host = env.WATCH_HOST ?? "127.0.0.1";
const token = env.WATCH_TOKEN?.trim() ?? "";
if (!Number.isInteger(port) || port < 1 || port > 65535 || new URL(origin).origin !== origin)
  throw Error("Invalid watch origin or port");
if ((mode !== "demo" || host !== "127.0.0.1" || origin !== "http://127.0.0.1:" + port) && token.length < 32)
  throw Error("Set a private WATCH_TOKEN of at least 32 characters");
if (
  (host !== "127.0.0.1" || mode !== "demo") &&
  !origin.startsWith("https://") &&
  !["localhost", "127.0.0.1"].includes(new URL(origin).hostname)
)
  throw Error("HTTPS required");
if (pstn(mode) && env.WATCH_ALLOW_CALLS !== "yes") throw Error("Outbound calls are disabled");
const key = simulated(mode) ? "" : required("BINANCE_KEY");
const feed = key ? new Binance({ key, secret: required("BINANCE_SECRET") }) : undefined;
const phone = pstn(mode)
  ? new Carrier({
      sid: required("TWILIO_ACCOUNT_SID"),
      token: required("TWILIO_AUTH_TOKEN"),
      to: required("WATCH_OWNER_PHONE"),
      from: required("TWILIO_FROM"),
      origin,
    })
  : undefined;
const vapid = mode === "demo" ? undefined : env.VAPID_PUBLIC_KEY;
if (mode === "live" && !vapid) throw Error("Configure push before live mode");
const push = vapid ? notifier(required("VAPID_SUBJECT"), vapid, required("VAPID_PRIVATE_KEY")) : undefined;
const dir = env.WATCH_DATA_DIR || fileURLToPath(new URL("../data/", import.meta.url));
mkdirSync(dir, { recursive: true, mode: 0o700 });
const store = new Store(dir + "/watch.sqlite", mode, [key, phone ? env.WATCH_OWNER_PHONE : "", vapid].join("|"));
const service = new WatchService(store, {
  feed,
  phone,
  vapid,
  push,
  ai: pstn(mode) ? env.OPENAI_API_KEY : undefined,
  model: env.OPENAI_MODEL,
});
const server = app(service, fileURLToPath(new URL("../../assistant/dist/", import.meta.url)), token, origin, phone);
server.listen(port, host, () => {
  service.start();
  console.log("Banns Night Watch [" + mode + "] " + origin + "/?view=watch&server=1");
});
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => {
    service.close();
    server.close();
  });
