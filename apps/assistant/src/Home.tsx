import { Character } from "./Character";
import { IconGhost, IconWave } from "./icons";
import { multiUser } from "./night/client";
import { t } from "./i18n";
import { WalletRow } from "./Wallet";

export const TALK_FIRST = () =>
  t("지금 고민 중인 매매를 같이 짚어 줘.", "Help me think through a trade.");

/** One face, one line, one button. Anything else has to earn its place here. */
export function Home({ due, hello, review, isPrivate, startVoice, signedIn, live, ready, connect }: {
  due: number; hello: { text: string; due: boolean }; review: () => void; isPrivate: boolean;
  startVoice: () => void; signedIn: boolean; live?: boolean; ready: boolean | null; connect: () => void;
}) {
  if (isPrivate) return <div className="home"><div className="private-hero">
    <IconGhost size={30} /><h1>{t("비공개 채팅", "Private chat")}</h1>
    <p>{t("이 대화는 남지 않아요.", "This chat is not saved.")}</p>
  </div></div>;
  const join = multiUser && !signedIn;
  return <div className="home partner-home">
    {!join && <WalletRow />}
    <Character plain size={136} color="#fcd535" />
    <h1>{hello.due ? t("그 판단, 어떻게 됐어요?", "How did that call turn out?") : t("뭐가 마음에 걸려요?", "What’s on your mind?")}</h1>
    {hello.due && <p>{hello.text}</p>}
    <button className={join ? "btn is-yellow" : "talk-live"} aria-label={join ? undefined : t("말하기", "Talk")} onClick={join ? connect : startVoice} disabled={signedIn && ready !== true}>
      {join ? t("시작하기", "Get started") : <IconWave size={30}/>}
    </button>
    {due > 0 && <button className="review-due" onClick={review}>{t(`다시 볼 판단 ${due}건`, `${due} decisions to revisit`)}</button>}
    {live && ready && <small>{t("통화 음성 처리 · ElevenLabs", "Call audio by ElevenLabs")}</small>}
    {signedIn && !ready && <small role="status">{ready === null ? t("연결 확인 중", "Connecting") : t("지금은 AI에 연결할 수 없어요.", "AI is unavailable right now.")}</small>}
  </div>;
}
