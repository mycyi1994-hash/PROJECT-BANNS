/* No imports, so the app and the server word a logged decision the same way. */
export type Logged = {
  thesis: string;
  test: string;
  outcome?: string;
  created: number;
  due: number;
  reviewed: number | null;
};

const clip = (x: string, n = 80) => (x.length > n ? x.slice(0, n - 1).trimEnd() + "…" : x);
const DAY = 86400000;
/** How long ago, in words. Digits here would later pass for figures the user gave. */
function ago(ms: number) {
  if (ms < DAY / 2) return "earlier today";
  if (ms < 2 * DAY) return "about a day ago";
  if (ms < 7 * DAY) return "earlier this week";
  if (ms < 31 * DAY) return "earlier this month";
  return "over a month ago";
}

/** The user's logged decisions as context for a conversation: what is due first, then open, then reviewed. */
export function decisionLines(rows: Logged[], now: number, limit = 8): string[] {
  const rank = (r: Logged) => (r.reviewed !== null ? 2 : r.due <= now ? 0 : 1);
  return rows
    .slice()
    .sort((a, b) => rank(a) - rank(b) || (b.reviewed ?? b.created) - (a.reviewed ?? a.created))
    .slice(0, limit)
    .map((r) =>
      [
        ["ready to look back on", "open", "reviewed"][rank(r)] + ", logged " + ago(now - r.created),
        `they thought "${r.thesis}"`,
        `would change their mind if "${r.test}"`,
        r.outcome && `what happened: "${r.outcome}"`,
      ]
        .filter(Boolean)
        .join("; "),
    );
}

/** What Banns says first. With a decision to look back on it picks that up; otherwise it just makes room. */
export function opener(rows: Logged[], now: number, lang: "ko" | "en"): { text: string; due: boolean } {
  const ko = lang === "ko";
  const due = rows.filter((r) => r.reviewed === null && r.due <= now).sort((a, b) => b.due - a.due)[0];
  if (due)
    return {
      due: true,
      text: ko
        ? `지난번에 이렇게 적어 두셨어요. “${clip(due.thesis)}” 그리고 “${clip(due.test)}”, 이러면 생각을 바꾸기로 하셨고요. 그 뒤로 어떻게 됐어요?`
        : `Last time you wrote “${clip(due.thesis)}”, and that you would change your mind if “${clip(due.test)}”. What happened since?`,
    };
  return { due: false, text: ko ? "왔어요? 오늘은 뭐가 마음에 걸려요?" : "Hey. What’s on your mind today?" };
}
