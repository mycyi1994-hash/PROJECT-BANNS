import { randomBytes } from "node:crypto";
import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import twilio from "twilio";
import { WebSocket, WebSocketServer } from "ws";
import type { Dial, Phone, WatchService } from "./service";
import type { Allowance } from "./db";

/**
 * Text-to-speech and speech-to-text for one call language. Left to Twilio's defaults, a Korean call is
 * read by whatever voice the default provider picks; naming them makes the call sound the same every night.
 * UNVERIFIED on a real call: the defaults below are a choice to try first, set from the environment.
 */
export type Voice = { ttsProvider: string; voice: string; transcriptionProvider: string; speechModel: string };
export const KOREAN_VOICE: Voice = {
  ttsProvider: "Google",
  voice: "ko-KR-Neural2-A",
  transcriptionProvider: "Google",
  speechModel: "telephony",
};
/** BANNS_KO_TTS_PROVIDER, BANNS_KO_VOICE, BANNS_KO_STT_PROVIDER, BANNS_KO_SPEECH_MODEL override the defaults. */
export function koreanVoice(env: Record<string, string | undefined>): Voice {
  const pick = (k: string, d: string) => {
    const v = env[k]?.trim();
    if (v && !/^[A-Za-z0-9_.-]{1,64}$/.test(v)) throw Error("Check " + k);
    return v || d;
  };
  return {
    ttsProvider: pick("BANNS_KO_TTS_PROVIDER", KOREAN_VOICE.ttsProvider),
    voice: pick("BANNS_KO_VOICE", KOREAN_VOICE.voice),
    transcriptionProvider: pick("BANNS_KO_STT_PROVIDER", KOREAN_VOICE.transcriptionProvider),
    speechModel: pick("BANNS_KO_SPEECH_MODEL", KOREAN_VOICE.speechModel),
  };
}
type Config = { sid: string; token: string; to: string; from: string; origin: string; korean?: Voice };
interface Dialer {
  create(options: Parameters<twilio.Twilio["calls"]["create"]>[0]): Promise<{ sid: string }>;
  end(sid: string): Promise<unknown>;
}
type Pending = { id: number; slug: string; sid?: string; ws?: WebSocket; canceled: boolean };
export function twiml(url: string, call: Dial, korean: Voice = KOREAN_VOICE) {
  const t = new twilio.twiml.VoiceResponse();
  t.connect().conversationRelay({
    url,
    language: call.lang === "ko" ? "ko-KR" : "en-US",
    ...(call.lang === "ko" ? korean : {}),
    welcomeGreeting: call.prompt,
    interruptible: "speech",
    welcomeGreetingInterruptible: "none",
    partialPrompts: false,
  });
  t.hangup();
  return t.toString();
}
/** Where placed calls are counted. On a multi-user server, the database, so a restart does not reset it. */
export type CallLedger = { spend(kind: string, user: number, now: number, a: Allowance): void };
/**
 * One ceiling on outbound calls in any 24 hours for the whole server, whoever they are for. Each user's
 * first `reserve` calls in 24 hours go through even when the ceiling is reached: the per-user limit
 * (5 a day in the engine) still applies, so the worst case is `perDay` plus `reserve` per user.
 */
export class CallBudget {
  private ledger: CallLedger;
  constructor(
    readonly perDay: number,
    private readonly now = Date.now,
    ledger?: CallLedger,
    readonly reserve = 1,
  ) {
    if (!Number.isInteger(perDay) || perDay < 1) throw Error("Check the daily call budget");
    this.ledger = ledger ?? memoryLedger();
  }
  take(user = 0) {
    try {
      this.ledger.spend("call", user, this.now(), { serverDay: this.perDay, reserve: this.reserve });
    } catch {
      throw Error("budget");
    }
  }
  /** The budget as one user's carrier sees it. */
  for(user: number) {
    return { take: () => this.take(user) };
  }
}
function memoryLedger(): CallLedger {
  const used: { user: number; at: number }[] = [];
  return {
    spend(_kind, user, now, a) {
      const day = used.filter((u) => u.at > now - 86400000);
      if (
        a.serverDay !== undefined &&
        day.length >= a.serverDay &&
        day.filter((u) => u.user === user).length >= (a.reserve ?? 0)
      )
        throw Error("rate");
      used.push({ user, at: now });
    },
  };
}
/** Sends a text from the shared Twilio number: verification codes and the plain missed-call text, nothing else. */
export type Sms = (to: string, body: string) => Promise<unknown>;
export function sms(config: { sid: string; token: string; from: string }): Sms {
  const client = twilio(config.sid, config.token, { timeout: 10000, autoRetry: false });
  return (to, body) => client.messages.create({ from: config.from, to, body });
}
/** One pre-registered destination. Never accept a number, a URL or TwiML from the UI. */
export class Carrier implements Phone {
  readonly suffix: string;
  readonly from: string;
  private dialer: Dialer;
  private pending?: Pending;
  private service?: WatchService;
  constructor(
    private config: Config,
    dialer?: Dialer,
    private budget?: { take(): void },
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
    this.from = config.from.slice(-4);
    const client = twilio(config.sid, config.token, { timeout: 10000, autoRetry: false });
    this.dialer = dialer ?? {
      create: (opts) => client.calls.create(opts),
      end: (sid) => client.calls(sid).update({ status: "completed" }),
    };
  }
  async dial(call: Dial) {
    if (this.pending) throw Error("busy");
    this.budget?.take();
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
      twiml: twiml(url, call, this.config.korean),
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
  /**
   * Ends the relay session after `ms`, so the goodbye is heard. ConversationRelay then falls through
   * to the TwiML <Hangup/>. If the session is still open a few seconds later, the call is ended outright.
   */
  close(id: number, ms: number) {
    const p = this.pending;
    if (!p || p.id !== id) return;
    const end = setTimeout(
      () => {
        if (this.pending !== p || p.ws?.readyState !== WebSocket.OPEN) return;
        p.ws.send(JSON.stringify({ type: "end" }));
        const force = setTimeout(() => this.hangup(id), 5000);
        force.unref?.();
      },
      Math.min(ms, 15000),
    );
    end.unref?.();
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
  /** Single-owner server: this carrier owns every WebSocket upgrade. */
  bind(server: Server, service: WatchService) {
    this.attach(service);
    const relay = new WebSocketServer({ noServer: true, maxPayload: 32768 });
    server.on("upgrade", (req, socket, head) => {
      if (!this.upgrade(relay, req, socket, head)) socket.destroy();
    });
  }
  attach(service: WatchService) {
    this.service = service;
  }
  /** True when the request was this carrier's relay socket (and was handled), false otherwise. */
  upgrade(relay: WebSocketServer, req: IncomingMessage, socket: Duplex, head: Buffer) {
    const p = this.pending,
      path = req.url,
      service = this.service;
    const signature = String(req.headers["x-twilio-signature"] ?? "");
    const { origin, token, sid } = this.config;
    if (
      !service ||
      !p ||
      p.ws ||
      path !== "/night/relay/" + p.slug ||
      !signature ||
      ![origin, origin.replace(/^https:/, "wss:")].some((base) =>
        twilio.validateRequest(token, signature, base + path, {}),
      )
    )
      return false;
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
    return true;
  }
}

/**
 * Many users, one server and one Twilio number. Each user has their own Carrier (their own
 * destination number); a call's status callback and relay socket carry a random per-call slug,
 * so they can only reach the carrier, and the user, that placed the call.
 */
export class Switchboard {
  private carriers = new Set<Carrier>();
  private relay = new WebSocketServer({ noServer: true, maxPayload: 32768 });
  add(c: Carrier) {
    this.carriers.add(c);
  }
  remove(c: Carrier) {
    this.carriers.delete(c);
  }
  status(path: string, signature: string, body: Record<string, string>) {
    for (const c of this.carriers) if (c.status(path, signature, body)) return true;
    return false;
  }
  bind(server: Server) {
    server.on("upgrade", (req, socket, head) => {
      for (const c of this.carriers) if (c.upgrade(this.relay, req, socket, head)) return;
      socket.destroy();
    });
  }
}
