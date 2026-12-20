import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const script = fileURLToPath(new URL("../scripts/voice.py", import.meta.url));
export type Voice = (mode: "listen" | "speak", input: Buffer, lang: "ko" | "en") => Promise<Buffer>;

export function localVoice(dir: string): Voice {
  let active = false;
  return async (mode, input, lang) => {
    if (active) throw Error("rate");
    if (mode === "listen" && (input.length < 8000 || input.length > 960000 || input.length % 2)) throw Error("body");
    if (mode === "speak" && (lang !== "ko" || !input.length || input.length > 8000)) throw Error("body");
    active = true;
    try {
      return await new Promise<Buffer>((resolve, reject) => {
        const child = execFile(join(dir, "voice/bin/python"), [script, mode, dir, lang], {
          timeout: 90000, maxBuffer: 8 * 1024 * 1024, encoding: "buffer",
          env: { PATH: process.env.PATH, OMP_NUM_THREADS: "3", OPENBLAS_NUM_THREADS: "1", PYTHONUTF8: "1" },
        }, (error, data) => error ? reject(Error("voice")) : resolve(data));
        child.stdin?.on("error", () => { /* exit callback reports worker failures */ });
        child.stdin?.end(input);
      });
    } finally { active = false; }
  };
}
