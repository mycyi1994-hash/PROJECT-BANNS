import Anthropic from "@anthropic-ai/sdk";
import { classify, intents, type Intent } from "@banns/watch/voice";

/** Call questions need a fast answer, so a small model only picks one label. */
export const CALL_MODEL = "claude-haiku-5-5";
export type Classify = (text: string) => Promise<Intent>;

const instructions = [
  "You label one spoken question from a crypto futures trader during a risk alert call. Korean or English.",
  "why: why the call happened or what changed. now: current risk, prices or distance to liquidation.",
  "rule: the watch limit or end time. compare: better or worse than before or than when they acknowledged.",
  "position: size, entry, leverage, profit or loss. trade: any action, order, transfer, setting change or advice to act.",
  "unknown: anything else. Output only the label.",
].join("\n");

/**
 * Local rules first; only a question they cannot place goes to the model.
 * The model returns a label and nothing else: spoken numbers, permissions and side effects never come from it.
 * Digits are masked before sending. A slow, failed or refused reply leaves the local label.
 */
export function classifier(client: Anthropic, model = CALL_MODEL, timeout = 2500): Classify {
  return async (text) => {
    const local = classify(text);
    if (local !== "unknown" || text.length > 300) return local;
    try {
      const r = await client.messages.create(
        {
          model,
          max_tokens: 64,
          thinking: { type: "disabled" },
          output_config: {
            effort: "low",
            format: {
              type: "json_schema",
              schema: {
                type: "object",
                properties: { intent: { type: "string", enum: [...intents] } },
                required: ["intent"],
                additionalProperties: false,
              },
            },
          },
          system: instructions,
          messages: [{ role: "user", content: text.replace(/[\d.,]+/g, "#") }],
        },
        { timeout, maxRetries: 0 },
      );
      if (r.stop_reason !== "end_turn") return local;
      const block = r.content.find((b) => b.type === "text");
      const label = JSON.parse(block?.type === "text" ? block.text : "{}").intent as Intent;
      return intents.includes(label) ? label : local;
    } catch {
      return local;
    }
  };
}
export const localOnly: Classify = async (text) => classify(text);
