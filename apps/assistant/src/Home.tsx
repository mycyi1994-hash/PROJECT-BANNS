import { Character } from "./Character";
import { IconGhost } from "./icons";
import { multiUser } from "./night/client";
import { t } from "./i18n";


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
      <Character size={112} color="#9287ff" />
      <h1>{t("지금 어떤 거래를 고민 중인가요?", "What trade are you considering?")}</h1>
      <p>{multiUser ? t("서버 대화는 30일간 보관돼요. 대화와 기억은 설정에서 지울 수 있어요.", "Chats are kept for 30 days. Manage chats and memories in Settings.") :
        t("결정하기 전에 진입 이유와 감당할 수 있는 손실을 함께 정리해요.", "Think through your reasons and the loss you could afford.")}</p>
    </div>
  );
}

export function Proposals({ onPick }: { onPick: (prompt: string) => void }) {
  const options = [
    [t("추가 진입", "Add to trade"), t("BTC 더 넣을까 고민 중이야", "Should I add to my BTC position?")],
    [t("손실 복기", "Review loss"), t("최근 손실을 같이 복기하고 싶어", "Help me review a recent loss")],
    [t("감시 설정", "Set watch"), t("아침 7시까지 BTC 청산가까지 3% 남으면 깨워줘", "Wake me at 3% until 7 am")],
  ];
  return <div className="proposals" aria-label={t("제안", "Suggestions")}>
    {options.map(([label, prompt]) => <button key={label} className="proposal" onClick={() => onPick(prompt)}>{label}</button>)}
  </div>;
}
