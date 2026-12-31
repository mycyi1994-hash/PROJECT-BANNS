import { useEffect, useRef, useState } from "react";
import { sessionToken } from "./server";
import type { Speech } from "./speech";

let audio: AudioContext | undefined;
/** A phone plays sound only when it was asked for in a tap: called in the tap, before anything is fetched. */
export function unlock() {
  try { audio ??= new AudioContext(); void audio.resume(); } catch { /* the browser's own voice is left */ }
}

/** One line said aloud: in Banns' own voice when the server has it, otherwise in the browser's. */
export function useLine(speech: Speech, own: boolean) {
  const [playing, setPlaying] = useState(false);
  const running = useRef<{ stop: () => void; level: () => number } | undefined>(undefined);
  const turn = useRef(0);
  const stop = () => {
    ++turn.current;
    running.current?.stop();
    running.current = undefined;
    setPlaying(false);
    speech.stop();
  };
  const latest = useRef(stop);
  latest.current = stop;
  useEffect(() => () => latest.current(), []);
  async function say(text: string) {
    stop();
    if (!speech.speakerOn) return;
    const mine = turn.current;
    try {
      if (!own || !audio) throw Error("browser");
      const r = await fetch("/api/voice/line", {
        method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(2500),
        headers: { Authorization: "Bearer " + sessionToken(), "Content-Type": "application/json" }, body: JSON.stringify({ text }),
      });
      if (!r.ok) throw Error("voice");
      const sound = await audio.decodeAudioData(await r.arrayBuffer());
      if (mine !== turn.current) return;
      const from = audio.createBufferSource(), meter = audio.createAnalyser(), wave = new Uint8Array(512);
      meter.fftSize = 512;
      from.buffer = sound;
      from.connect(meter).connect(audio.destination);
      from.onended = () => { if (mine === turn.current) { running.current = undefined; setPlaying(false); } };
      running.current = {
        stop: () => { from.onended = null; from.stop(); },
        level: () => { meter.getByteTimeDomainData(wave); return Math.min(1, wave.reduce((n, x) => Math.max(n, Math.abs(x - 128)), 0) / 70); },
      };
      from.start();
      setPlaying(true);
    } catch { if (mine === turn.current) speech.say("line", text); }
  }
  return { say, stop, speaking: playing || speech.playing, level: playing ? () => running.current?.level() ?? 0 : undefined };
}
