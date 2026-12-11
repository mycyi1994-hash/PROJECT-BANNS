import { suggestions } from "./data";
import { IconGhost } from "./icons";

export function Home({ name, isPrivate, onPick }: { name: string; isPrivate: boolean; onPick: (s: string) => void }) {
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
      <div className="logo-mark" aria-hidden="true">
        <span />
      </div>
      <h1>
        {name}님, {greet}
      </h1>
      <p className="home-sub">무엇을 도와드릴까요? 돈이 움직이는 일은 꼭 먼저 물어볼게요.</p>
      <div className="suggestions">
        {suggestions.map((s) => (
          <button key={s} onClick={() => onPick(s)}>
            {s}
          </button>
        ))}
      </div>
    </div>
  );
}
