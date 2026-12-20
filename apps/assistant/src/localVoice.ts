import { getLang } from "./i18n";
import { sessionToken } from "./server";

async function voice(mode: "listen" | "speak", body: BodyInit, signal: AbortSignal) {
  const token = sessionToken();
  if (!token) throw Error("session");
  const res = await fetch("/api/voice/" + mode + "?lang=" + getLang(), {
    method: "POST", cache: "no-store", redirect: "error", body,
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/octet-stream" },
    signal: AbortSignal.any([signal, AbortSignal.timeout(95000)]),
  });
  if (!res.ok || sessionToken() !== token) throw Error("voice");
  return res;
}

/** Audio is captured only while the dock is open. Release the device before transcription. */
export function capture(onText: (text: string, done: boolean) => void, end: () => void,
  fail: () => void, processing: () => void) {
  const controller = new AbortController();
  const { signal } = controller;
  let stream: MediaStream | undefined;
  let ctx: AudioContext | undefined;
  let node: AudioWorkletNode | undefined;
  const release = () => {
    stream?.getTracks().forEach(track => track.stop());
    if (node) { node.port.onmessage = null; node.disconnect(); }
    if (ctx) void ctx.close().catch(() => {});
    ctx = undefined;
  };
  async function record() {
    ctx = new AudioContext();
    await ctx.resume();
    if (signal.aborted) return;
    await ctx.audioWorklet.addModule("/banns-mic.js");
    if (signal.aborted) return;
    stream = await navigator.mediaDevices.getUserMedia({audio: { echoCancellation: true, noiseSuppression: true }});
    if (signal.aborted) return release();
    stream.getAudioTracks()[0].onended = () => {
      if (!signal.aborted && ctx) { release(); fail(); }
    };
    const frames: Int16Array<ArrayBuffer>[] = [];
    let duration = 0, voiced = 0, quiet = 0;
    node = new AudioWorkletNode(ctx, "banns-pcm");
    node.port.onmessage = async ({data}: MessageEvent<Int16Array<ArrayBuffer>>) => {
      if (signal.aborted || !ctx) return;
      duration++;
      let energy = 0;
      for (const n of data) energy += n*n;
      if (Math.sqrt(energy/data.length) > 320) { voiced++; quiet = 0; }
      else quiet++;
      frames.push(data);
      if (!voiced && frames.length > 6) frames.shift();
      if (duration < 550 && (voiced < 4 || quiet < 22)) return;
      release();
      if (voiced < 4) return end();
      processing();
      try {
        const res = await voice("listen", new Blob(frames), signal);
        const {text} = await res.json();
        if (signal.aborted) return;
        if (!text || /^\s*[[(].*[\])]\s*$/.test(text)) end();
        else onText(text, true);
      } catch { if (!signal.aborted) fail(); }
    };
    ctx.createMediaStreamSource(stream).connect(node);
    node.connect(ctx.destination);
  }
  void record().catch(() => { release(); if (!signal.aborted) fail(); });
  return () => { controller.abort(); release(); };
}

export function speakLocal(text: string, rate: number, started: () => void, finish: (failed?: boolean) => void) {
  const controller = new AbortController();
  const ctx = new AudioContext();
  void (async () => {
    await ctx.resume();
    const res = await voice("speak", text, controller.signal);
    const audio = await ctx.decodeAudioData(await res.arrayBuffer());
    if (controller.signal.aborted) return;
    const source = ctx.createBufferSource();
    source.buffer = audio;
    source.playbackRate.value = rate;
    source.connect(ctx.destination);
    source.onended = () => { if (!controller.signal.aborted) finish(); };
    started();
    source.start();
  })().catch(() => { if (!controller.signal.aborted) finish(true); });
  return () => { controller.abort(); void ctx.close().catch(() => {}); };
}
