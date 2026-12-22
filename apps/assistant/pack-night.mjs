// One downloadable demo, built from the very same components as the hosted app.
// No service worker, server, private configuration, remote assets or account link.
import { build } from "vite";
import react from "@vitejs/plugin-react";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

// Live calls need a server, so their kit (about 2 MB) stays out of the offline file.
const noCalls = {
  name: "no-live-calls",
  enforce: "pre",
  load: (id) => (id.endsWith("/src/liveCall.ts") ? "export const openCall = () => Promise.reject(Error('offline'));" : undefined),
};
const result = await build({
  configFile: false,
  envDir: false,
  publicDir: false,
  define: { "process.env.NODE_ENV": JSON.stringify("production"), "import.meta.env.VITE_BANNS_API_URL": "undefined" },
  plugins: [noCalls, react()],
  build: {
    write: false,
    target: "es2022",
    cssCodeSplit: false,
    lib: { entry: resolve("src/night/standalone.tsx"), name: "NightWatchDemo", formats: ["iife"] },
  },
});
const files = (Array.isArray(result) ? result : [result]).flatMap((b) => b.output);
const js = files.find((f) => f.type === "chunk").code;
const css = files.find((f) => f.fileName.endsWith(".css")).source;
const page = `<!doctype html>
<html lang="ko" data-export="demo"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#ffffff">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'">
<title>Banns · Trading Partner</title>
<style>${css}</style></head><body>
<div id="root"><noscript>브라우저에서 JavaScript를 켜면 모의 통화를 체험할 수 있어요. Open in a browser with JavaScript enabled.</noscript></div>
<script>${js.replaceAll("</script", "<\\/script")}</script></body></html>`;
await mkdir("dist", { recursive: true });
await writeFile("dist/Banns_Night_Watch_Demo.html", page);
