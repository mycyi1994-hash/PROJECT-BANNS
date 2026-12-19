import { proposals } from "./api";
import { useApp } from "./app-context";
import { IconBolt, IconChevronRight, IconGhost } from "./icons";
import { loadDone } from "./Lab";
import { pct, t, usd } from "./i18n";
import { useStore, vaultStatus } from "./store";
import { tourSeen } from "./Tour";
import { Gem, useCountUp } from "./ui";
import { remote } from "./night/client";

function greeting(name: string) {
  const h = new Date().getHours();
  const ko = h < 5 ? "늦은 밤이에요" : h < 12 ? "좋은 아침이에요" : h < 18 ? "좋은 오후예요" : "좋은 저녁이에요";
  const en = h < 5 ? "Up late" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
  return t(`${ko}, ${name}님`, `${en}, ${name}`);
}

/** The words a one-tap "talk before you trade" sends: weighing a trade, so the talk-through rules apply. */
export const TALK_FIRST = () =>
  t("BTC 들어갈까 고민 중이야. 주문하기 전에 같이 짚어 줘.", "I'm thinking about buying BTC. Talk it through with me before I place the order.");

export function Home({ isPrivate }: { isPrivate: boolean }) {
  const s = useStore();
  const { go, name, ask } = useApp();
  const total = useCountUp(s.total);
  if (isPrivate) {
    return (
      <div className="home">
        <div className="private-hero">
          <IconGhost size={30} />
          <h1>{t("비공개 채팅", "Private chat")}</h1>
          <p>{t("기록에 남지 않아요", "Nothing is saved")}</p>
        </div>
      </div>
    );
  }
  const frozen = s.vault.paused;
  return (
    <div className="home">
      <p className="home-hi">{greeting(name)}</p>
      <button className="talk-first" onClick={() => ask(TALK_FIRST())}>
        <b>{t("주문 전에 얘기하기", "Talk before you trade")}</b>
        <span>{t("하라 말라 안 해요. 질문 하나씩 같이 정리해요.", "No yes or no. One question at a time.")}</span>
        <IconChevronRight size={16} />
      </button>
      {/* The total and the vault line come from the sample account: not shown as the user's own on a server. */}
      {!remote && (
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
          <span className="glance-sub" />
          <IconChevronRight size={16} />
        </button>
      </div>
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
      <b>
        <IconBolt size={13} /> {t("방어 테스트", "Attack lab")}
      </b>
    </button>
  );
  const tour = !tourSeen() && (
    <button key="tour" role="listitem" className="proposal is-tour" onClick={startTour}>
      <b>{t("3분 둘러보기", "3-minute tour")}</b>
    </button>
  );
  return (
    <div className="proposals" role="list" aria-label={t("제안", "Suggestions")}>
      <button role="listitem" className="proposal" onClick={() => onPick(TALK_FIRST())}>
        <b>{t("주문 전에 얘기하기", "Talk before you trade")}</b>
      </button>
      <button role="listitem" className="proposal" onClick={() => onPick(t("아침 7시까지 BTC 청산가까지 3% 남으면 깨워줘", "Wake me at 3% until 7 am"))}>
        <b>{t("밤새 지켜봐 줘", "Watch overnight")}</b>
      </button>
      {tour}
      {list.map((p, i) => [
        i === 1 && labFresh ? lab : null,
        <button key={p.id} role="listitem" className={`proposal${p.hot ? " is-hot" : ""}`} onClick={() => onPick(p.prompt)}>
          <b>{p.title}</b>
        </button>,
      ])}
    </div>
  );
}
