import { proposals } from "./api";
import { useApp } from "./app-context";
import { IconBolt, IconChevronRight, IconGhost, IconSnow } from "./icons";
import { BellButton } from "./Inbox";
import { loadDone } from "./Lab";
import { num, pct, t, usd } from "./i18n";
import { useStore, vaultStatus } from "./store";
import { tourSeen } from "./Tour";
import { Gem, useCountUp } from "./ui";

function greeting(name: string) {
  const h = new Date().getHours();
  const ko = h < 5 ? "늦은 밤이에요" : h < 12 ? "좋은 아침이에요" : h < 18 ? "좋은 오후예요" : "좋은 저녁이에요";
  const en = h < 5 ? "Up late" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
  return t(`${ko}, ${name}님`, `${en}, ${name}`);
}

export function Home({ isPrivate }: { isPrivate: boolean }) {
  const s = useStore();
  const { go, name } = useApp();
  const total = useCountUp(s.total);
  if (isPrivate) {
    return (
      <div className="home">
        <div className="private-hero">
          <IconGhost size={30} />
          <h1>{t("비공개 채팅", "Private chat")}</h1>
          <p>{t("이 대화는 기록에 남지 않고 창을 닫으면 완전히 지워져요.", "This chat is not saved and disappears when you close it.")}</p>
        </div>
      </div>
    );
  }
  const frozen = s.vault.paused;
  return (
    <div className="home">
      <div className="home-top">
        <p className="home-hi">{greeting(name)}</p>
        <BellButton className="round-btn small" />
      </div>
      <div className="glance">
        <button className="glance-row" onClick={() => go("portfolio")}>
          <span className="glance-label">{t("총자산", "Total")}</span>
          <b>{usd(total, 0)}</b>
          <span className={`glance-chg ${s.dayChange.usd >= 0 ? "up" : "down"}`}>{pct(s.dayChange.pct)}</span>
          <IconChevronRight size={16} />
        </button>
        <button className={`glance-row${frozen ? " is-frozen" : ""}`} onClick={() => go("rules")}>
          <span className="glance-label">
            <Gem size={10} /> {t("금고", "Vault")}
          </span>
          <b>{vaultStatus(s).label}</b>
          <span className="glance-sub">
            {t(`규칙 ${s.rules.length}개 · 오늘 ${num(s.remaining)} 남음`, `${s.rules.length} rules · ${num(s.remaining)} left today`)}
          </span>
          <IconChevronRight size={16} />
        </button>
      </div>
      {frozen && (
        <button className="home-frozen" onClick={() => go("rules")}>
          <IconSnow size={18} />
          <span>{t("금고가 정지 상태예요. 지금은 아무것도 나가지 않아요.", "The vault is frozen. Nothing can leave right now.")}</span>
          <IconChevronRight size={16} />
        </button>
      )}
    </div>
  );
}

export function Proposals({ onPick }: { onPick: (prompt: string) => void }) {
  const s = useStore();
  const { go, startTour } = useApp();
  const list = proposals(s);
  // Until the first attack has been run, the lab is the thing most worth a tap.
  const labFresh = !Object.keys(loadDone()).length;
  const lab = (
    <button key="lab" role="listitem" className="proposal is-lab" onClick={() => go("lab")}>
      <small className="proposal-tag">
        <IconBolt size={11} /> {t("방어 테스트", "Attack lab")}
      </small>
      <b>{t("AI가 속으면 돈이 나갈까요?", "If the AI is fooled, does money leave?")}</b>
      <span>{t("가짜 메일로 직접 공격해 보기", "Attack your own vault with a fake email")}</span>
    </button>
  );
  const tour = !tourSeen() && (
    <button key="tour" role="listitem" className="proposal is-tour" onClick={startTour}>
      <small className="proposal-tag">{t("처음이세요?", "New here?")}</small>
      <b>{t("3분 둘러보기", "Take the 3-minute tour")}</b>
      <span>{t("승인, 차단, 규칙을 직접 해봐요", "Approve, get refused, set a rule")}</span>
    </button>
  );
  return (
    <div className="proposals" role="list" aria-label={t("먼저 드리는 제안", "Suggestions for you")}>
      {tour}
      {list.map((p, i) => [
        i === 1 && labFresh ? lab : null,
        <button key={p.id} role="listitem" className={`proposal${p.hot ? " is-hot" : ""}`} onClick={() => onPick(p.prompt)}>
          <small className="proposal-tag">
            {p.hot && <i className="proposal-dot" aria-hidden="true" />}
            {p.tag}
          </small>
          <b>{p.title}</b>
          <span>{p.sub}</span>
        </button>,
      ])}
    </div>
  );
}
