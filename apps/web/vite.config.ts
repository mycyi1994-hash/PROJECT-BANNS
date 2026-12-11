import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
// @ts-expect-error plain ESM helper shared with the production server
import { createApiHandler } from "./server/api.mjs";

function bannsApi(env: Record<string, string>): Plugin {
  return {
    name: "banns-api",
    configureServer(server) {
      const handle = createApiHandler(env);
      server.middlewares.use(async (req, res, next) => {
        if (!(await handle(req, res))) next();
      });
    },
    configurePreviewServer(server) {
      const handle = createApiHandler(env);
      server.middlewares.use(async (req, res, next) => {
        if (!(await handle(req, res))) next();
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = { ...process.env, ...loadEnv(mode, process.cwd(), "") } as Record<string, string>;
  return {
    base: env.BASE_PATH || "/",
    plugins: [react(), bannsApi(env)],
    build: { target: "es2022", chunkSizeWarningLimit: 2000 },
  };
});
