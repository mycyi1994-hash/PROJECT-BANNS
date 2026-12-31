import { randomBytes, timingSafeEqual } from "node:crypto";
import type { ServerResponse } from "node:http";
import type { Turn } from "@banns/agent/brain";
import { opener } from "@banns/agent/record";
import { heldOpening, type WalletView } from "@banns/agent/walletview";
import { unpackCharts } from "@banns/agent/market";
import { follow, told, type Outcome } from "@banns/agent/act";
import { question } from "@banns/agent/order";
import { COINS, MAX_LEVERAGE } from "@banns/agent/aster";
import type { Chat } from "./chat";
import type { Db, User } from "./db";

/**
 * Live voice through an ElevenLabs agent. ElevenLabs hears, takes turns and speaks; every answer comes
 * from here. The browser opens the call with a short-lived signed URL, and ElevenLabs then asks this
 * server for each reply on the OpenAI-compatible "custom LLM" route, naming the call by its ticket.
 * https://elevenlabs.io/docs/eleven-agents/customization/llm/custom-llm
 */
export type LiveConfig = {
  key: string;
  agent: string;
  /** ElevenLabs sends this back as the custom LLM's API key. Nobody else may ask for replies. */
  secret: string;
  minutes?: number;
  /** The voice for a single line spoken outside a call. Without it the browser speaks. */
  voice?: string;
};
/** Calls opened per user. Replies on a call have their own allowance in chat.ts. */
export const CALLS = { hour: 12, day: 40, serverDay: 1000 };
export const LINES = { hour: 40, day: 150, serverDay: 4000 };
const IDLE = 60_000;
/** How long a reply waits for the app to say what its action came to. An order takes a second or two. */
const ACTING = 7000;

type Call = {
  user: number;
  thread: string;
  until: number;
  epoch: number;
  /** The conversation before this call. */
  before: Turn[];
  /** How many of the call's messages are in the user's history already. */
  saved: number;
  /** The newest finished exchange. ElevenLabs' next request says what was really heard of it. */
  last?: { at: number; user: string; text: string };
  timer?: NodeJS.Timeout;
  /** What they hold, kept current by their own app while the call lasts. */
  wallet?: WalletView;
  /** What the app did on hearing a sentence, until the reply to that sentence has used it. */
  report?: { outcome: Outcome; at: number };
  waiting?: (o: Outcome) => void;
  /** The action turn last answered: asked again (a retry), it gets the same words. */
  acted?: { at: number; said: string; text: string };
};

/** The spoken messages in an OpenAI-style request, without its system prompt. */
export function spoken(messages: unknown): Turn[] {
  if (!Array.isArray(messages)) throw Error("chat");
  return messages.flatMap((m): Turn[] => {
    if (m?.role !== "user" && m?.role !== "assistant") return [];
    const text = Array.isArray(m.content)
      ? m.content.map((p: { text?: unknown }) => (typeof p?.text === "string" ? p.text : "")).join("")
      : m.content;
    return [{ role: m.role, text: typeof text === "string" ? text.trim() : "" }];
  });
}

export class LiveVoice {
  private calls = new Map<string, Call>();
  constructor(
    private o: { db: Db; chat: Chat; config: LiveConfig; fetcher?: typeof fetch; now?: () => number; acting?: number },
  ) {
    if (o.config.secret.length < 32) throw Error("BANNS_VOICE_SECRET: at least 32 characters");
  }
  private now() {
    return (this.o.now ?? Date.now)();
  }
  allows(auth: string) {
    const a = Buffer.from("Bearer " + this.o.config.secret),
      b = Buffer.from(auth);
    return a.length === b.length && timingSafeEqual(a, b);
  }
  /** Opens a call for a signed-in user: where the browser connects, and what Banns says first. */
  async open(user: User, thread: string, wallet?: WalletView) {
    const { db, config } = this.o;
    const now = this.now();
    db.spend("call_open", user.id, now, CALLS);
    const r = await (this.o.fetcher ?? fetch)(
      "https://api.elevenlabs.io/v1/convai/conversation/get-signed-url?agent_id=" + encodeURIComponent(config.agent),
      { headers: { "xi-api-key": config.key }, redirect: "error", signal: AbortSignal.timeout(8000) },
    ).catch(() => undefined);
    const url = r?.ok ? ((await r.json().catch(() => ({}))) as { signed_url?: unknown }).signed_url : undefined;
    if (typeof url !== "string" || !url.startsWith("wss://")) throw Error("voice");
    // One call at a time: opening another ends the one before.
    for (const [id, c] of this.calls) if (c.user === user.id || c.until < now) this.end(id);
    const scope = db.scope(user.id);
    const before = scope.history(32, thread).map((m) => ({ role: m.role, text: unpackCharts(m.body).text }));
    const lang = user.lang === "en" ? "en" : "ko";
    const hello = opener(scope.reflections(), now, lang);
    const first = wallet?.held
      ? heldOpening(lang)
      : before.length && !hello.due
        ? lang === "ko"
          ? "네, 이어서 얘기해요."
          : "Okay, let’s pick it up."
        : hello.text;
    const ticket = randomBytes(24).toString("base64url");
    const minutes = config.minutes ?? 30;
    this.calls.set(ticket, {
      user: user.id,
      thread,
      until: now + minutes * 60000,
      epoch: scope.epochs.chat,
      before,
      saved: 0,
      wallet,
    });
    return { url, ticket, first, lang, minutes };
  }
  wallet(ticket: string, user: number, wallet?: WalletView) {
    const c = this.calls.get(ticket);
    if (!c || c.user !== user) return false;
    // What the call is about stays what it was when it began.
    if (wallet) c.wallet = { ...wallet, held: c.wallet?.held };
    return true;
  }
  /** The app acted on what it heard (sent an order, closed, rested) and says what came of it. */
  did(ticket: string, user: number, outcome: Outcome, wallet?: WalletView) {
    const c = this.calls.get(ticket);
    if (!c || c.user !== user) return false;
    if (wallet) c.wallet = wallet;
    if (c.waiting) c.waiting(outcome);
    else c.report = { outcome, at: Date.now() };
    return true;
  }
  /** The app's word on the action this turn asked for, or nothing if it does not come in time. */
  private reported(c: Call, signal: AbortSignal) {
    const r = c.report;
    c.report = undefined;
    if (r && Date.now() - r.at < 15_000) return Promise.resolve<Outcome | undefined>(r.outcome);
    return new Promise<Outcome | undefined>((resolve) => {
      const over = (o?: Outcome) => {
        clearTimeout(timer);
        c.waiting = undefined;
        signal.removeEventListener("abort", stop);
        resolve(o);
      };
      const stop = () => over();
      const timer = setTimeout(over, this.o.acting ?? ACTING);
      signal.addEventListener("abort", stop);
      c.waiting = over;
    });
  }
  /** One line in Banns' own voice, for the moment it steps in. */
  async line(user: User, text: unknown) {
    const { db, config } = this.o;
    if (!config.voice || typeof text !== "string" || !text.trim() || text.length > 200) throw Error("voice");
    db.spend("line", user.id, this.now(), LINES);
    const r = await (this.o.fetcher ?? fetch)(
      `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(config.voice)}?output_format=mp3_44100_64`,
      {
        method: "POST",
        headers: { "xi-api-key": config.key, "content-type": "application/json" },
        body: JSON.stringify({
          text,
          model_id: "eleven_flash_v2_5",
          language_code: /[가-힣]/.test(text) ? "ko" : "en",
        }),
        redirect: "error",
        signal: AbortSignal.timeout(6000),
      },
    ).catch(() => undefined);
    if (!r?.ok) throw Error("voice");
    return Buffer.from(await r.arrayBuffer());
  }
  get speaks() {
    return !!this.o.config.voice;
  }
  /** Puts what was said on the call, up to `end`, into the user's history. */
  private keep(c: Call, turns: Turn[], end: number) {
    const scope = this.o.db.scope(c.user);
    if (!this.o.db.user(c.user) || scope.epochs.chat !== c.epoch) return;
    for (; c.saved < end; c.saved++) {
      const t = turns[c.saved];
      if (/[\p{L}\p{N}]/u.test(t.text)) scope.say(t.role, t.text.slice(0, 8000), this.now(), c.thread);
    }
  }
  /** The last exchange has no later request to confirm it: it is kept as spoken. */
  private settle(c: Call) {
    clearTimeout(c.timer);
    const l = c.last;
    c.last = undefined;
    if (!l || c.saved !== l.at) return;
    const turns: Turn[] = [];
    turns[l.at] = { role: "user", text: l.user };
    turns[l.at + 1] = { role: "assistant", text: l.text };
    this.keep(c, turns, l.at + 2);
  }
  end(ticket: string, user?: number) {
    const c = this.calls.get(ticket);
    if (!c || (user !== undefined && c.user !== user)) return false;
    this.settle(c);
    this.calls.delete(ticket);
    return true;
  }
  close() {
    for (const id of [...this.calls.keys()]) this.end(id);
  }
  /** One reply on a call, streamed as OpenAI chat completion chunks. */
  async answer(input: Record<string, any>, res: ServerResponse, signal: AbortSignal) {
    const ticket = input.elevenlabs_extra_body?.banns_ticket;
    const c = typeof ticket === "string" ? this.calls.get(ticket) : undefined;
    const user = c && this.o.db.user(c.user);
    if (!c || !user) throw Error("voice");
    const turns = spoken(input.messages);
    const said = turns.at(-1);
    if (said?.role !== "user") throw Error("chat");
    const ko = user.lang !== "en";
    const id = "chatcmpl-" + randomBytes(9).toString("base64url"),
      created = Math.floor(this.now() / 1000);
    res.writeHead(200, { "Content-Type": "text/event-stream", "X-Accel-Buffering": "no" });
    const send = (delta: object, finish: string | null = null) =>
      res.write(
        "data: " +
          JSON.stringify({
            id,
            created,
            object: "chat.completion.chunk",
            model: "banns",
            choices: [{ index: 0, delta, finish_reason: finish }],
          }) +
          "\n\n",
      );
    const done = () => {
      send({}, "stop");
      res.end("data: [DONE]\n\n");
    };
    send({ role: "assistant" });
    const at = turns.length - 1;
    // Before this turn, the request itself says what was heard, including where Banns was cut off.
    c.last = undefined;
    clearTimeout(c.timer);
    this.keep(c, turns, at);
    if (this.now() > c.until) {
      send({
        content: ko
          ? "오늘 통화는 여기까지 할게요. 나머지는 채팅으로 이어서 얘기해요."
          : "That’s our time for this call. Let’s carry on in chat.",
      });
      return done();
    }
    const lang = ko ? "ko" : "en";
    const settleLater = (text: string) => {
      c.last = { at, user: said.text, text };
      c.timer = setTimeout(() => this.settle(c), IDLE);
      c.timer.unref();
    };
    // What the sentence does is decided by fixed rules, the same ones the app runs on hearing it.
    // The app acts; Banns says what the app found. Only a funded wallet can act.
    const act = c.wallet
      ? follow(
          turns.filter((t) => t.role === "user").map((t) => t.text),
          { coins: COINS, maxLeverage: MAX_LEVERAGE, coin: c.wallet.holdings[0]?.coin },
        )
      : undefined;
    if (act && act.do !== "lay") {
      let text: string;
      if (c.acted?.at === at && c.acted.said === said.text) text = c.acted.text;
      else if (act.do === "ask") text = question(act.slot, act.draft, lang);
      else if (act.do === "drop") text = told({ did: "dropped" }, lang);
      else text = told(await this.reported(c, signal), lang);
      if (signal.aborted) return;
      c.acted = { at, said: said.text, text };
      send({ content: text });
      settleLater(text);
      return done();
    }
    try {
      const reply = await this.o.chat(user, said.text.slice(0, 2000) || "…", c.thread, signal, {
        voice: true,
        // An order just laid out is on their screen as a card: Banns talks about it without repeating it.
        wallet: act && c.wallet ? { ...c.wallet, laid: { coin: act.order.coin, side: act.order.side } } : c.wallet,
        // The model takes no empty messages: a turn without words is a pause.
        history: [...c.before, ...turns.slice(0, at)].map((t) => ({ ...t, text: t.text || "…" })),
        onText: (content) => void send({ content }),
      });
      settleLater(reply.text);
    } catch (e) {
      if (signal.aborted) return;
      send({
        content:
          e instanceof Error && e.message === "rate"
            ? ko
              ? "오늘은 꽤 오래 얘기했네요. 조금 쉬었다가 다시 만나요."
              : "We’ve talked for a good while. Let’s take a break and come back."
            : ko
              ? "잠깐 연결이 불안정했어요. 한 번만 다시 말해 줄래요?"
              : "I lost the connection for a second. Could you say that again?",
      });
    }
    done();
  }
}
