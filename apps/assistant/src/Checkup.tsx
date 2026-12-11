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
  /** Shown while the check is open. */
  fix: string;
  /** Shown once it passes. */
  good: string;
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
      fix: t("출금 권한이 켜진 API 키가 있어요", "An API key has withdrawals enabled"),
      good: t("AI는 거래소에서 돈을 빼낼 수 없어요", "The AI cannot pull money out of an exchange"),
      go: "connect",
    },
    {
      id: "limit",
      ok: s.vault.dailyLimit <= Math.max(500, s.total * 0.1),
      weight: 15,
      title: t("하루 한도가 자산의 10% 이하", "Daily limit within 10% of assets"),
      fix: t("한도가 자산에 비해 커요. 낮추는 건 바로 적용돼요", "The limit is large for your balance. Lowering it applies at once"),
      good: t("하루에 나갈 수 있는 돈이 정해져 있어요", "What can leave in one day is capped"),
      go: "rules",
    },
    {
      id: "new-address",
      ok: !!s.hasRule("new-address"),
      weight: 15,
      title: t("처음 보는 주소는 따로 확인", "New addresses need their own approval"),
      fix: t("새 주소 확인 규칙이 꺼져 있어요", "The new-address rule is off"),
      good: t("한 번도 안 보낸 주소는 한도 안이어도 물어봐요", "An address you never paid is asked about, even inside the limit"),
      go: "rules",
    },
    {
      id: "allowance",
      ok: s.allowances === 0,
      weight: 15,
      title: t("무제한 토큰 권한 없음", "No unlimited token permissions"),
      fix: t(`무제한 권한 ${s.allowances}건이 열려 있어요`, `${s.allowances} unlimited permission still open`),
      good: t("지갑에 열려 있는 무제한 권한이 없어요", "No open-ended permissions on your wallet"),
      ask: t("무제한 토큰 권한 회수해줘", "Revoke my unlimited token approvals"),
    },
    {
      id: "cooldown",
      ok: !!s.hasRule("cooldown"),
      weight: 10,
      title: t("손실 뒤 멈춤 규칙", "Pause after a loss"),
      fix: t("복수 매매를 막는 규칙이 없어요", "Nothing stops a revenge trade"),
      good: t("손실 직후에는 금고가 새 주문을 막아요", "The vault refuses new orders right after a loss"),
      ask: t("손실 나면 30분 동안 주문 막아줘", "Block orders for 30 minutes after a loss"),
    },
    {
      id: "leverage",
      ok: !!s.hasRule("leverage"),
      weight: 10,
      title: t("레버리지 상한", "Leverage cap"),
      fix: t("레버리지에 상한이 없어요", "Leverage has no ceiling"),
      good: t("정한 배수를 넘는 주문은 막혀요", "Orders above your multiple are refused"),
      ask: t("레버리지는 5배까지만", "Cap leverage at 5x"),
    },
    {
      id: "lab",
      ok: lab >= 3,
      weight: 15,
      title: t("방어 테스트 3개 이상 통과", "Three or more attacks tested"),
      fix: t(`5개 중 ${lab}개만 해봤어요`, `Only ${lab} of 5 tried so far`),
      good: t(`5개 중 ${lab}개를 직접 확인했어요`, `${lab} of 5 checked by you`),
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
  const verdict = score >= 85 ? t("단단해요", "Locked down") : score >= 60 ? t("괜찮지만 빈틈이 있어요", "Decent, with gaps") : t("먼저 손볼 곳이 있어요", "Needs attention first");

  return (
    <div className="page">
      <section className="checkup-hero">
        <Ring value={score / 100} size={92} tone={tone}>
          <b>{score}</b>
        </Ring>
        <div>
          <small>{t("보안 점수", "Security score")}</small>
          <b>{verdict}</b>
          <span>{open.length ? t(`${open.length}가지를 고치면 100점이에요`, `${open.length} fixes away from 100`) : t("지금 고칠 것이 없어요", "Nothing to fix right now")}</span>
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
                    <small>{c.fix}</small>
                  </span>
                  <IconChevronRight size={17} className="muted" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="section">
        <h2 className="section-title">{t("지키고 있는 것", "Already in place")}</h2>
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
                    <small>{c.good}</small>
                  </span>
                </div>
              </li>
            ))}
        </ul>
      </section>
      <p className="fine">{t("점수는 이 앱 안의 설정만 봐요. 기기 보안과 거래소 계정 보안은 따로 챙겨야 해요.", "The score only reads settings inside this app. Device and exchange-account security are still yours to keep.")}</p>
    </div>
  );
}
