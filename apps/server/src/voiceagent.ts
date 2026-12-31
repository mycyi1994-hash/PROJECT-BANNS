import { pathToFileURL } from "node:url";

/**
 * Makes the ElevenLabs agent that docs/PARTNER.md describes, or points an existing one at this server's
 * address. `deploy/keys.sh` runs it with the server's settings and saves the agent ID it prints.
 */
const API = "https://api.elevenlabs.io/v1/convai/";
export type VoiceSetup = {
  key: string;
  origin: string;
  secret: string;
  agent?: string;
  voice?: string;
  minutes?: number;
};

export const agentBody = (o: VoiceSetup, secretId: string) => ({
  name: "Banns",
  conversation_config: {
    agent: {
      language: "ko",
      prompt: {
        // Every answer comes from this server. Without this, ElevenLabs would answer slow turns with a model
        // of its own, which knows none of Banns' rules.
        backup_llm_config: { preference: "disabled" },
        cascade_timeout_seconds: 15,
        llm: "custom-llm",
        custom_llm: { url: o.origin + "/v1", model_id: "banns", api_key: { secret_id: secretId } },
      },
    },
    tts: { ...(o.voice ? { voice_id: o.voice } : {}), text_normalisation_type: "elevenlabs" },
    // The default ends a call after ten minutes.
    conversation: { max_duration_seconds: (o.minutes ?? 30) * 60 },
    language_presets: { en: { overrides: {} } },
  },
  platform_settings: {
    // Only a call this server opened may connect, and that call may set these three things.
    auth: { enable_auth: true },
    overrides: {
      custom_llm_extra_body: true,
      conversation_config_override: { agent: { first_message: true, language: true } },
    },
    privacy: { record_voice: false },
  },
});

export async function voiceAgent(o: VoiceSetup, fetcher: typeof fetch = fetch): Promise<string> {
  if (o.secret.length < 32 || !o.origin.startsWith("https://")) throw Error("setup");
  const ask = async (path: string, method = "GET", body?: unknown) => {
    const r = await fetcher(API + path, {
      method,
      headers: { "xi-api-key": o.key, ...(body ? { "content-type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
    });
    // Only the service's own words for the problem: the request held the secret.
    if (!r.ok) throw Error(`ElevenLabs ${r.status} ${(await r.text()).replaceAll(o.secret, "***").slice(0, 400)}`);
    return (await r.json()) as any;
  };
  let id = o.agent;
  if (id) {
    const now = await ask("agents/" + encodeURIComponent(id));
    const llm = now?.conversation_config?.agent?.prompt?.custom_llm;
    if (!llm) throw Error("That agent does not use a custom LLM.");
    await ask("agents/" + encodeURIComponent(id), "PATCH", {
      conversation_config: { agent: { prompt: { custom_llm: { ...llm, url: o.origin + "/v1" } } } },
    });
  } else {
    const { secret_id } = await ask("secrets", "POST", {
      type: "new",
      name: "banns-voice-" + Date.now(),
      value: o.secret,
    });
    id = (await ask("agents/create", "POST", agentBody(o, String(secret_id)))).agent_id as string;
  }
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]{8,}$/.test(id)) throw Error("agent id");
  // The same request the server makes at the start of a call.
  await ask("conversation/get-signed-url?agent_id=" + encodeURIComponent(id));
  return id;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = process.env;
  voiceAgent({
    key: env.ELEVENLABS_API_KEY ?? "",
    origin: env.WATCH_ORIGIN ?? "",
    secret: env.BANNS_VOICE_SECRET ?? "",
    agent: env.ELEVENLABS_AGENT_ID || undefined,
    voice: env.ELEVENLABS_VOICE_ID || undefined,
    minutes: Number(env.BANNS_VOICE_MINUTES || 30),
  }).then(console.log, (e) => {
    console.error(String(e.message));
    process.exit(1);
  });
}
