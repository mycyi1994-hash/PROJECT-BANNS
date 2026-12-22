/* No imports, so the app can split a reply the same way for speech. */
/** Where a finished sentence ends. A dot after a digit is a decimal or a list number, not an end. */
const END = /(?:(?<!\d)\.|[!?…。？！])["'”’)\]]*\s+|\n+/;

/** Takes the first finished sentence off the front of `text`. Undefined while it is still being written. */
export function sentence(text: string): [first: string, rest: string] | undefined {
  // Blank space before a sentence belongs to it, so nothing is lost when the parts are joined again.
  const lead = text.length - text.trimStart().length;
  const m = END.exec(text.slice(lead));
  if (!m) return undefined;
  const at = lead + m.index + m[0].length;
  return [text.slice(0, at), text.slice(at)];
}
