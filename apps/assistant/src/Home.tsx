import { proposals } from "./api";
import { useApp } from "./app-context";
import { IconChevronRight, IconGhost } from "./icons";
import { t } from "./i18n";
import { useStore } from "./store";

export function greeting(name: string) {
  const h = new Date().getHours();
  const ko = h < 5 ? "늦은 밤이에요" : h < 12 ? "좋은 아침이에요" : h < 18 ? "좋은 오후예요" : "좋은 저녁이에요";
  const en = h < 5 ? "Up late" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
  return t(`${ko}, ${name}님`, `${en}, ${name}`);
}

/** The words a one-tap "talk before you trade" sends: weighing a trade, so the talk-through rules apply. */
export const TALK_FIRST = () =>
  t("BTC 들어갈까 고민 중이야. 주문하기 전에 같이 짚어 줘.", "I'm thinking about buying BTC. Talk it through with me before I place the order.");

export function Home({ isPrivate }: { isPrivate: boolean }) {
  const { name, ask } = useApp();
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
  return (
    <div className="home">
      <p className="home-hi">{greeting(name)}</p>
      <button className="talk-first" onClick={() => ask(TALK_FIRST())}>
        <b>{t("주문 전에 얘기하기", "Talk before you trade")}</b>
        <span>{t("하라 말라 안 해요. 질문 세 개로 같이 정리해요.", "No yes or no. Three questions, together.")}</span>
        <IconChevronRight size={16} />
      </button>
    </div>
  );
}

export function Proposals({ onPick }: { onPick: (prompt: string) => void }) {
  const s = useStore();
  const list = proposals(s);
  // The talk-before-you-trade card sits just above: no second copy here.
  return (
    <div className="proposals" role="list" aria-label={t("제안", "Suggestions")}>
      <button role="listitem" className="proposal" onClick={() => onPick(t("아침 7시까지 BTC 청산가까지 3% 남으면 깨워줘", "Wake me at 3% until 7 am"))}>
        <b>{t("밤새 지켜봐 줘", "Watch overnight")}</b>
      </button>
      {list.map((p) => (
        <button key={p.id} role="listitem" className={`proposal${p.hot ? " is-hot" : ""}`} onClick={() => onPick(p.prompt)}>
          <b>{p.title}</b>
        </button>
      ))}
    </div>
  );
}
