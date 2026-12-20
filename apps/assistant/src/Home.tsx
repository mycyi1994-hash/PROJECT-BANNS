import { Character } from "./Character";
import { IconGhost, IconWave, IconClock, IconChevronRight, IconSwap, IconBulb, IconSnow } from "./icons";
import { multiUser } from "./night/client";
import { t, tx } from "./i18n";
import type { Conversation } from "./model";

export const TALK_FIRST = () =>
  t("지금 고민 중인 매매를 같이 짚어 줘.", "Help me think through a trade.");

export function Home({ due, review, isPrivate, recent, resume, voice, startVoice, signedIn, ready, connect }: {
  due: number; review: () => void; isPrivate: boolean; recent?: Conversation; resume: (id: string) => void; voice: boolean;
  startVoice: () => void; signedIn: boolean; ready: boolean | null; connect: () => void;
}) {
  if (isPrivate) return <div className="home"><div className="private-hero">
    <IconGhost size={30} /><h1>{t("비공개 채팅", "Private chat")}</h1>
    <p>{t("대화와 저장한 기준을 불러오거나 남기지 않아요.", "No chat history or principles are read or saved.")}</p>
  </div></div>;
  const join = multiUser && !signedIn;
  return <div className="home partner-home">
    <div className="partner-orbit" aria-hidden="true">
      <span/><span/><i/><i/><i/>
      <Character size={176} color="#fcd535" listening={voice} />
    </div>
    <h1>{t("어떤 생각을 하고 계세요?", "What’s on your mind?")}</h1>
    <p>{voice ? t("편하게 말씀하세요. 듣고 있을게요.", "Take your time. I’m listening.") :
      t("투자 아이디어부터 망설이는 이유까지, 반스와 함께 짚어봐요.", "Talk through a trade, challenge an idea or unpack a tough decision.")}</p>
    {!voice && <button className="talk-live" onClick={join ? connect : startVoice} disabled={signedIn && ready !== true}>
      <IconWave size={23}/>{join ? t("로그인하고 대화하기", "Sign in to talk") : t("반스와 음성 대화", "Talk to Banns")}
    </button>}
    {!voice && due > 0 && <button className="pick-up review-due" onClick={review}>
      <IconClock size={17}/><b>{t(`다시 볼 판단 ${due}건`, `${due} decisions to revisit`)}</b><IconChevronRight size={16}/>
    </button>}
    {!voice && recent && <button className="pick-up" onClick={() => resume(recent.id)}>
      <IconClock size={17}/><b>{t("이어가기", "Resume")}</b><span>{tx(recent.title)}</span><IconChevronRight size={16}/>
    </button>}
    {join && <small>{t("거래소 키나 지갑 없이 대화할 수 있어요.", "No exchange key or wallet needed.")}</small>}
    {signedIn && !ready && <small role="status">{ready === null ? t("대화 연결 확인 중…", "Checking chat…") : t("AI에 연결할 수 없어요. 서버 설정을 확인해 주세요.", "AI is unavailable. Check server configuration.")}</small>}
  </div>;
}

export function Proposals({ onPick }: { onPick: (prompt: string) => void }) {
  const options = [
    { Icon: IconSwap, label: t("반대 관점", "Challenge me"), prompt: t("내 투자 가설에 반대 근거를 찾아줘.", "Challenge my investment thesis.") },
    { Icon: IconSnow, label: t("마음 정리", "Take a pause"), prompt: t("기회를 놓칠까 봐 마음이 급해. 잠깐 같이 생각해 줘.", "I’m afraid I’ll miss out. Help me pause for a moment.") },
    { Icon: IconBulb, label: t("매매 복기", "Review a trade"), prompt: t("최근 매매를 결과보다 결정 과정 위주로 복기하고 싶어.", "Help me review a trade based on my decision process.") },
  ];
  return <div className="proposals" aria-label={t("대화 시작", "Start a conversation")}>
    {options.map(({Icon, label, prompt}) => <button className="proposal" key={label} onClick={() => onPick(prompt)}><Icon size={17}/>{label}</button>)}
  </div>;
}
