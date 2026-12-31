import { t } from "./i18n";
import { multiUser, remote } from "./night/client";
import { useSession } from "./server";
import { useApp } from "./app-context";

/**
 * Screens that still run on the built-in sample account even on a server: the server does not feed
 * them yet. On a server they say so instead of reading as the user's own numbers.
 */
export const SAMPLE_SCREENS = [
  "portfolio",
  "journal",
  "report",
  "checkup",
  "lab",
  "activity",
  "inbox",
  "companions",
  "rules",
  "tasks",
] as const;
export const sampleScreen = (view: string) => (SAMPLE_SCREENS as readonly string[]).includes(view);

/**
 * Where the numbers on screen come from, always visible under the top bar: sample data in the demo,
 * or the signed-in user's own account on an assistant server. Without it a sample position reads
 * like the user's own.
 */
export function DataSource() {
  const token = useSession();
  const { view } = useApp();
  const kind = !remote ? "demo" : !multiUser && !view.startsWith("watch") ? "sample" : !token ? "locked" : sampleScreen(view) ? "sample" : "mine";
  const text =
    kind === "demo"
      ? t("예시 데이터", "Sample data")
      : kind === "sample"
        ? t("예시 데이터", "Sample data")
        : kind === "mine"
        ? t("내 계정 · 조회 전용", "Your account · Read-only")
        : t("로그인 전", "Not signed in");
  if (kind === "locked" && view === "connect") return null;
  // On a real account the label matters where account figures are: the watch.
  if (kind === "mine" && !view.startsWith("watch")) return null;
  return (
    <div className={`source is-${kind === "sample" ? "demo" : kind}`} role="status">
      {text}
    </div>
  );
}
