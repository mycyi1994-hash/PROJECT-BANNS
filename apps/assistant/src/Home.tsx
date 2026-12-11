import { IconGhost } from "./icons";

export function Home({ isPrivate }: { isPrivate: boolean }) {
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
  return (
    <div className="home">
      <div className="home-mark" aria-hidden="true">
        <span />
      </div>
    </div>
  );
}

type Proposal = { title: string; sub: string; prompt: string; hot?: boolean };

/** What the bot brings up first, shown as one row of short cards above the composer. */
const proposals: Proposal[] = [
  { title: "오늘 22:30 미국 물가 발표", sub: "쉽게 알려드릴까요?", prompt: "오늘 밤 중요한 경제 일정 알려줘", hot: true },
  { title: "손실 후 바로 재진입 2번", sub: "규칙 걸어둘까요?", prompt: "내 최근 매매 습관 분석해줘" },
  { title: "BTC 24시간 +2.4%", sub: "지금 어떤지 볼까요?", prompt: "BTC 지금 어때?" },
  { title: "지민에게 보낼 50 USDC", sub: "지난주 약속한 금액이에요", prompt: "친구한테 50 USDC 보내줘" },
];

export function Proposals({ onPick }: { onPick: (prompt: string) => void }) {
  return (
    <div className="proposals" role="list" aria-label="먼저 드리는 제안">
      {proposals.map((p) => (
        <button key={p.title} role="listitem" className={`proposal${p.hot ? " is-hot" : ""}`} onClick={() => onPick(p.prompt)}>
          <b>
            {p.hot && <i className="proposal-dot" aria-hidden="true" />}
            {p.title}
          </b>
          <span>{p.sub}</span>
        </button>
      ))}
    </div>
  );
}
