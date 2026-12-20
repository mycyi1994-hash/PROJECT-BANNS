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
      ? t("데모 · 예시 데이터예요. 실제 계좌가 아니에요", "Demo · Sample data, not a real account")
      : kind === "sample"
        ? t("예시 화면 · 이 화면은 아직 내 계좌와 연결되지 않았어요", "Sample screen · Not connected to your account yet")
        : kind === "mine"
        ? t("내 계정 · 주문 권한 없는 감시", "Your account · Read-only monitoring")
        : t("로그인 전 · 아직 내 데이터가 없어요", "Not signed in · No data of yours yet");
  return (
    <div className={`source is-${kind === "sample" ? "demo" : kind}`} role="status">
      <span className="source-dot" aria-hidden="true" />
      {text}
    </div>
  );
}
