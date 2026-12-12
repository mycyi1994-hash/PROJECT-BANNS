import { useApp, type View } from "./app-context";
import { IconCheck, IconChevronRight } from "./icons";
import { t } from "./i18n";
import { loadDone } from "./Lab";
import { useStore, type Store } from "./store";
import { Ring } from "./ui";

type Check = {
  id: string;
  ok: boolean;
  weight: number;
  title: string;
  ask?: string;
  go?: View;
};

export function checks(s: Store): Check[] {
  const lab = Object.values(loadDone()).filter(Boolean).length;
  const trading = s.venues.filter((v) => v.connected && v.kind === "cex");
  return [
    {
      id: "withdraw",
      ok: trading.every((v) => v.connected?.access === "read") || !!s.rules.find((r) => r.kind === "withdraw-lock"),
      weight: 20,
      title: t("거래소 출금 권한 꺼짐", "Exchange withdrawals are off"),
      go: "connect",
    },
    {
      id: "limit",
      ok: s.vault.dailyLimit <= Math.max(500, s.total * 0.1),
      weight: 15,
      title: t("하루 한도가 자산의 10% 이하", "Daily limit within 10% of assets"),
      go: "rules",
    },
    {
      id: "new-address",
      ok: !!s.hasRule("new-address"),
      weight: 15,
      title: t("처음 보는 주소는 따로 확인", "New addresses need their own approval"),
      go: "rules",
    },
    {
      id: "allowance",
      ok: s.allowances === 0,
      weight: 15,
      title: t("무제한 토큰 권한 없음", "No unlimited token permissions"),
      ask: t("무제한 토큰 권한 회수해줘", "Revoke my unlimited token approvals"),
    },
    {
      id: "cooldown",
      ok: !!s.hasRule("cooldown"),
      weight: 10,
      title: t("손실 뒤 멈춤 규칙", "Pause after a loss"),
      ask: t("손실 나면 30분 동안 주문 막아줘", "Block orders for 30 minutes after a loss"),
    },
    {
      id: "leverage",
      ok: !!s.hasRule("leverage"),
      weight: 10,
      title: t("레버리지 상한", "Leverage cap"),
      ask: t("레버리지는 5배까지만", "Cap leverage at 5x"),
    },
    {
      id: "lab",
      ok: lab >= 3,
      weight: 15,
      title: t("방어 테스트 3개 이상 통과", "Three or more attacks tested"),
      go: "lab",
    },
  ];
}

export const checkupScore = (list: Check[]) => Math.round((list.filter((c) => c.ok).reduce((a, c) => a + c.weight, 0) / list.reduce((a, c) => a + c.weight, 0)) * 100);

/** One number for "how well is this account locked down", with a one-tap fix for each gap. */
export function Checkup() {
  const s = useStore();
  const { ask, go } = useApp();
  const list = checks(s);
  const score = checkupScore(list);
  const open = list.filter((c) => !c.ok);
  const tone = score >= 85 ? "up" : score >= 60 ? "gold" : "down";

  return (
    <div className="page">
      <section className="checkup-hero">
        <Ring value={score / 100} size={92} tone={tone}>
          <b>{score}</b>
        </Ring>
        <div>
          <small>{t("보안 점수", "Security score")}</small>
          <b>{open.length ? t(`고칠 것 ${open.length}개`, `${open.length} to fix`) : t("모두 통과", "All passed")}</b>
        </div>
      </section>

      {open.length > 0 && (
        <section className="section">
          <h2 className="section-title">{t("고칠 것", "To fix")}</h2>
          <ul className="rows">
            {open.map((c) => (
              <li key={c.id}>
                <button className="row" onClick={() => (c.ask ? ask(c.ask) : c.go && go(c.go))}>
                  <span className="check-dot is-open">+{c.weight}</span>
                  <span className="row-text">
                    <b>{c.title}</b>
                  </span>
                  <IconChevronRight size={17} className="muted" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="section">
        <h2 className="section-title">{t("통과", "Passed")}</h2>
        <ul className="rows">
          {list
            .filter((c) => c.ok)
            .map((c) => (
              <li key={c.id}>
                <div className="row">
                  <span className="check-dot is-ok">
                    <IconCheck size={15} />
                  </span>
                  <span className="row-text">
                    <b>{c.title}</b>
                  </span>
                </div>
              </li>
            ))}
        </ul>
      </section>
    </div>
  );
}
