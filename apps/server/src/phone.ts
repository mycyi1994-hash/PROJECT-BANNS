import { randomBytes } from "node:crypto";
import type { Server } from "node:http";
import twilio from "twilio";
import { WebSocket, WebSocketServer } from "ws";
import type { Dial, Phone, WatchService } from "./service";

type Config = { sid: string; token: string; to: string; from: string; origin: string };
interface Dialer {
  create(options: Parameters<twilio.Twilio["calls"]["create"]>[0]): Promise<{ sid: string }>;
  end(sid: string): Promise<unknown>;
}
type Pending = { id: number; slug: string; sid?: string; ws?: WebSocket; canceled: boolean };
export function twiml(url: string, call: Dial) {
  const t = new twilio.twiml.VoiceResponse();
  t.connect().conversationRelay({
    url,
    language: call.lang === "ko" ? "ko-KR" : "en-US",
    welcomeGreeting: call.prompt,
    interruptible: "speech",
    welcomeGreetingInterruptible: "none",
    partialPrompts: false,
  });
  t.hangup();
  return t.toString();
}
/** One pre-registered destination. Never accept a number, a URL or TwiML from the UI. */
export class Carrier implements Phone {
  readonly suffix: string;
  private dialer: Dialer;
  private pending?: Pending;
  private service?: WatchService;
  constructor(
    private config: Config,
    dialer?: Dialer,
  ) {
    if (
      !/^AC[a-f\d]{32}$/i.test(config.sid) ||
      ![config.to, config.from].every((n) => /^\+[1-9]\d{7,14}$/.test(n)) ||
      config.to === config.from ||
      !config.origin.startsWith("https://") ||
      new URL(config.origin).origin !== config.origin
    )
      throw Error("Check Twilio configuration");
    this.suffix = config.to.slice(-4);
    const client = twilio(config.sid, config.token, { timeout: 10000, autoRetry: false });
    this.dialer = dialer ?? {
      create: (opts) => client.calls.create(opts),
      end: (sid) => client.calls(sid).update({ status: "completed" }),
    };
  }
  async dial(call: Dial) {
    if (this.pending) throw Error("busy");
    const p: Pending = { id: call.id, slug: randomBytes(24).toString("hex"), canceled: false };
    this.pending = p;
    const { to, from, origin } = this.config;
    const url = origin.replace(/^https:/, "wss:") + "/night/relay/" + p.slug;
    const result = await this.dialer.create({
      from,
      to,
      record: false,
      timeout: 20,
      timeLimit: call.seconds,
      twiml: twiml(url, call),
      statusCallback: origin + "/night/status/" + p.slug,
      statusCallbackMethod: "POST",
      statusCallbackEvent: ["completed"],
    });
    p.sid = result.sid;
    if (p.canceled) this.terminate(p.sid);
  }
  private terminate(sid: string) {
    void this.dialer.end(sid).catch(() => {});
  }
  hangup(id: number) {
    const p = this.pending;
    if (!p || p.id !== id) return;
    this.pending = undefined;
    p.canceled = true;
    p.ws?.close();
    if (p.sid) this.terminate(p.sid);
  }
  speak(id: number, text: string) {
    const p = this.pending;
    if (p && p.id === id && p.ws?.readyState === WebSocket.OPEN) {
      p.ws.send(JSON.stringify({ type: "text", token: text, last: true, interruptible: true }));
    }
  }
  status(path: string, signature: string, body: Record<string, string>) {
    const { token, origin, sid } = this.config;
    const p = this.pending;
    if (
      !p ||
      path !== "/night/status/" + p.slug ||
      body.AccountSid !== sid ||
      !twilio.validateRequest(token, signature, origin + path, body) ||
      (p.sid && p.sid !== body.CallSid)
    )
      return false;
    if (["completed", "busy", "failed", "no-answer", "canceled"].includes(body.CallStatus)) {
      this.service?.ended(p.id, body.CallStatus === "failed");
    }
    return true;
  }
  bind(server: Server, service: WatchService) {
    this.service = service;
    const relay = new WebSocketServer({ noServer: true, maxPayload: 32768 });
    server.on("upgrade", (req, socket, head) => {
      const p = this.pending,
        path = req.url;
      const signature = String(req.headers["x-twilio-signature"] ?? "");
      const { origin, token, sid } = this.config;
      if (
        !p ||
        p.ws ||
        path !== "/night/relay/" + p.slug ||
        !signature ||
        ![origin, origin.replace(/^https:/, "wss:")].some((base) =>
          twilio.validateRequest(token, signature, base + path, {}),
        )
      ) {
        socket.destroy();
        return;
      }
      relay.handleUpgrade(req, socket, head, (ws) => {
        p.ws = ws;
        let ready = false;
        const deadline = setTimeout(() => {
          if (!ready) ws.terminate();
        }, 6000);
        ws.on("error", () => service.ended(p.id, true));
        ws.on("close", () => {
          clearTimeout(deadline);
          service.ended(p.id);
        });
        ws.on("message", (data) => {
          if (p.canceled) return;
          try {
            const event = JSON.parse(data.toString());
            if (!ready) {
              if (
                event.type !== "setup" ||
                !p.sid ||
                event.callSid !== p.sid ||
                event.accountSid !== sid ||
                !service.connected(p.id)
              ) {
                ws.terminate();
                return;
              }
              ready = true;
              clearTimeout(deadline);
            } else if (event.type === "prompt" && event.last === true && typeof event.voicePrompt === "string") {
              void service.reply(p.id, event.voicePrompt);
            } else if (event.type === "interrupt") service.interrupt();
            else if (event.type === "error") service.ended(p.id, true);
          } catch {
            ws.terminate();
          }
        });
      });
    });
  }
}
