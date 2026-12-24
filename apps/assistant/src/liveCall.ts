import type { Conversation } from "@elevenlabs/client";
import rawAudio from "@elevenlabs/client/worklets/rawAudioProcessor.js?url&no-inline";
import playback from "@elevenlabs/client/worklets/audioConcatProcessor.js?url&no-inline";
import resampler from "@alexanderolsen/libsamplerate-js/dist/libsamplerate.worklet.js?url&no-inline";
import { call } from "./server";
import { described, refresh } from "./wallet-aster";
import type { Outcome } from "@banns/agent/act";

/** A live voice call: ElevenLabs hears and speaks, this app's own server decides what Banns says. */
export type LiveEvents = {
  onReady: () => void;
  onMode: (mode: "speaking" | "listening") => void;
  onSaid: (who: "me" | "banns", text: string) => void;
  /** The call is over; `failed` when it was not a normal ending. */
  onEnd: (failed: boolean) => void;
};
export type LiveCall = {
  mute: (on: boolean) => void; level: (banns: boolean) => number; end: () => Promise<void>;
  /** What the app did on hearing a sentence: Banns' reply to that sentence waits for it. */
  did: (outcome: Outcome) => void;
  /** The wallet changed by a tap, not a sentence. */
  moved: () => void;
};
type Opened = { url: string; ticket: string; first: string; lang: "ko" | "en"; minutes: number };

export async function openCall(thread: string, on: LiveEvents, cancel: AbortSignal): Promise<LiveCall> {
  const o = await call<Opened>("voice/open", { thread, wallet: described() }, cancel);
  let session: Conversation | undefined;
  let over = false;
  // Banns keeps up with the position while they talk.
  const tell = window.setInterval(() => void refresh().then(() => call("voice/wallet", { ticket: o.ticket, wallet: described() })).catch(() => undefined), 15_000);
  const end = async () => {
    if (over) return;
    over = true;
    window.clearInterval(tell);
    await session?.endSession().catch(() => undefined);
    // Tells the server the last exchange is final, so it is in the history before the app reads it back.
    await call("voice/end", { ticket: o.ticket }).catch(() => undefined);
  };
  try {
    // Loaded only when a call starts: most visits never need it.
    const { Conversation } = await import("@elevenlabs/client");
    cancel.throwIfAborted();
    session = await Conversation.startSession({
      signedUrl: o.url,
      connectionType: "websocket",
      customLlmExtraBody: { banns_ticket: o.ticket },
      overrides: { agent: { firstMessage: o.first, language: o.lang } },
      workletPaths: { rawAudioProcessor: rawAudio, audioConcatProcessor: playback },
      libsampleratePath: resampler,
      onModeChange: ({ mode }) => !over && on.onMode(mode),
      onMessage: ({ message, role }) => !over && on.onSaid(role === "user" ? "me" : "banns", message),
      onDisconnect: (d) => {
        if (over) return;
        void end().then(() => on.onEnd(d.reason === "error"));
      },
    });
    cancel.throwIfAborted();
  } catch (e) {
    await end();
    throw e;
  }
  on.onReady();
  return {
    mute: (muted) => session?.setMicMuted(muted),
    level: (banns) => (over || !session ? 0 : banns ? session.getOutputVolume() : session.getInputVolume()),
    end,
    did: (did) => void call("voice/did", { ticket: o.ticket, did, wallet: described() }).catch(() => undefined),
    moved: () => void call("voice/wallet", { ticket: o.ticket, wallet: described() }).catch(() => undefined),
  };
}
