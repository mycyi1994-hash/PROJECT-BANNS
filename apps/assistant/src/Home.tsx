import { suggestions } from "./data";
import { Character } from "./Character";
import { IconAlarm, IconGhost } from "./icons";

type Props = {
  name: string;
  isPrivate: boolean;
  onPick: (s: string) => void;
  onRemind: () => void;
};

export function Home({ name, isPrivate, onPick, onRemind }: Props) {
  if (isPrivate) {
    return (
      <div className="home">
        <div className="private-hero">
          <IconGhost size={30} />
          <h1>비공개 채팅</h1>
          <p>이 대화는 기록에 남지 않고 창을 닫으면 완전히 지워져요.</p>
        </div>
      </div>
    );
  }
  const hour = new Date().getHours();
  const greet = hour < 6 ? "늦은 밤이에요" : hour < 12 ? "좋은 아침이에요" : hour < 18 ? "좋은 오후예요" : "좋은 저녁이에요";
  return (
    <div className="home">
      <div className="home-bot">
        <Character color="#f3ba2f" size={120} listening />
        <h1>
          {name}님, {greet}
        </h1>
      </div>

      {/* The bot speaks first: today's most important event, in plain words. */}
      <div className="nudge">
        <div className="nudge-head">
          <span className="nudge-dot" /> 비비가 먼저 알려드려요
          <span className="nudge-time">오늘 22:30</span>
        </div>
        <p>
          오늘 밤 <b>미국 물가 발표</b>가 있어요. 예상보다 높게 나오면 코인과 주식이 같이 흔들릴 수 있어요.
        </p>
        <div className="nudge-actions">
          <button className="btn-yellow" onClick={() => onPick("오늘 밤 중요한 경제 일정 알려줘")}>
            쉽게 알려줘
          </button>
          <button className="btn-ghost" onClick={onRemind}>
            <IconAlarm size={17} /> 10분 전 알림
          </button>
        </div>
      </div>

      <div className="suggestions">
        {suggestions
          .filter((s) => !s.includes("경제 일정"))
          .map((s) => (
            <button key={s} onClick={() => onPick(s)}>
              {s}
            </button>
          ))}
      </div>
    </div>
  );
}
