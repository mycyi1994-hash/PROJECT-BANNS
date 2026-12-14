/**
 * The number rule: every number in a reply must come from this turn's tool results, the user's own
 * words or saved memories. A number the model made up, or worked out itself, fails the check and the
 * reply is rewritten. Small counting numbers (0 to 10) are exempt.
 */
const strip = (text: string) =>
  text
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/0x[0-9a-fA-F]+/g, " ")
    .replace(/\b(?:claude|gpt)-[\w.-]+/gi, " ");

export function numbers(text: string): number[] {
  return (strip(text).match(/\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g) ?? [])
    .map((n) => Number(n.replace(/,/g, "")))
    .filter(Number.isFinite);
}

const decimals = (n: number) => (String(n).split(".")[1] ?? "").length;

/** Does `said` faithfully state `source`, allowing only rounding to the precision it was said at? */
function states(said: number, source: number) {
  if (said === source) return true;
  const d = decimals(said);
  if (Math.abs(Number(source.toFixed(d)) - said) < 1e-9) return true;
  // "97,500" for 97,512.3 rounds to hundreds; allow rounding by up to 0.1% of the value.
  return source !== 0 && Number.isInteger(said) && Math.abs(said - source) / Math.abs(source) <= 0.001;
}

/** Numbers in `reply` that no source supports. Empty means the reply passes. */
export function unsupported(reply: string, sources: string[]): number[] {
  const known = sources.flatMap(numbers);
  return [...new Set(numbers(reply))].filter(
    (n) => !(Number.isInteger(n) && n >= 0 && n <= 10) && !known.some((k) => states(n, k) || states(n, Math.abs(k))),
  );
}
