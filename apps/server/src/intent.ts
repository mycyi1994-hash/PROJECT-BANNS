import { classify, intents, type Intent } from "@banns/watch/voice";

/** Send only short follow-up text. Spoken numbers, permissions and side effects
 * never come from the model. A timeout always leaves the local intents available. */
export async function intent(text: string, key?: string, model = "gpt-5-mini", http = fetch): Promise<Intent> {
  const local = classify(text);
  if (local !== "unknown" || !key || text.length > 300) return local;
  try {
    const r = await http("https://api.openai.com/v1/responses", {
      method: "POST",
      signal: AbortSignal.timeout(3200),
      redirect: "error",
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        store: false,
        input: text.replace(/[\d.,]+/g, "#"),
        instructions:
          "Classify a Korean or English call question. why = why the alert happened, now = current risk or changes since alert, rule = what limits apply, trade = any action, advice, transfer, setting change or order. Otherwise unknown. Only classify.",
        text: {
          format: {
            type: "json_schema",
            name: "question",
            strict: true,
            schema: {
              type: "object",
              properties: { intent: { type: "string", enum: intents } },
              required: ["intent"],
              additionalProperties: false,
            },
          },
        },
        max_output_tokens: 320,
      }),
    });
    if (!r.ok) return local;
    const result = (await r.json()) as { output?: { type: string; content?: { type: string; text: string }[] }[] };
    const value = result.output
      ?.find((o) => o.type === "message")
      ?.content?.find((c) => c.type === "output_text")?.text;
    const label: Intent = JSON.parse(value || "{}").intent;
    return intents.includes(label) ? label : local;
  } catch {
    return local;
  }
}
