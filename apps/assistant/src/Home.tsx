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

type Proposal = { tag: string; title: string; sub: string; prompt: string; hot?: boolean };

/**
 * What the bot brings up first. Each one is about the person's own money or habits,
 * not general news: an event that touches their position, a position near danger,
 * a habit that costs them, and a door left open to their wallet.
 */
const proposals: Proposal[] = [
  { tag: "일정", title: "22:30 미국 물가 발표", sub: "ETH 롱에 영향 있어요", prompt: "오늘 밤 물가 발표 일정 알려줘", hot: true },
  { tag: "포지션", title: "ETH 롱 청산가까지 8%", sub: "증거금을 더 넣을까요?", prompt: "ETH 롱 청산 위험 알려줘" },
  { tag: "습관", title: "손실 후 바로 재진입 2번", sub: "30분 멈춤 규칙 걸까요?", prompt: "손실 나면 30분 동안 주문 막는 규칙 걸어줘" },
  { tag: "보안", title: "무제한 토큰 권한 1건", sub: "어제 연결한 사이트예요", prompt: "열려 있는 무제한 토큰 권한 회수해줘" },
];

export function Proposals({ onPick }: { onPick: (prompt: string) => void }) {
  return (
    <div className="proposals" role="list" aria-label="먼저 드리는 제안">
      {proposals.map((p) => (
        <button key={p.title} role="listitem" className={`proposal${p.hot ? " is-hot" : ""}`} onClick={() => onPick(p.prompt)}>
          <small className="proposal-tag">
            {p.hot && <i className="proposal-dot" aria-hidden="true" />}
            {p.tag}
          </small>
          <b>{p.title}</b>
          <span>{p.sub}</span>
        </button>
      ))}
    </div>
  );
}
