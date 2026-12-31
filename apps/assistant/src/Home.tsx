import type { Person } from "./desk/crew";
import { IconGhost, IconWave } from "./icons";
import { multiUser } from "./night/client";
import { t } from "./i18n";
import { WalletRow } from "./Wallet";

export const TALK_FIRST = () => t("지금 고민 중인 매매를 같이 짚어 줘.", "Help me think through a trade.");

/** Carry role context into an editable draft. The user still chooses what to send. */
export function Home({
  team,
  due,
  hello,
  review,
  isPrivate,
  startVoice,
  signedIn,
  ready,
  connect,
}: {
  team?: Person[];
  due: number;
  hello: { text: string; due: boolean };
  review: () => void;
  isPrivate: boolean;
  startVoice: () => void;
  signedIn: boolean;
  ready: boolean | null;
  connect: () => void;
}) {
  if (isPrivate)
    return (
      <div className="home">
        <div className="private-hero">
          <IconGhost size={30} />
          <h1>{t("비공개 채팅", "Private chat")}</h1>
          <p>{t("이 대화는 남지 않아요.", "This chat is not saved.")}</p>
        </div>
      </div>
    );
  const join = multiUser && !signedIn;
  return (
    <div className="home partner-home">
      {!join && !team && <WalletRow />}
      {team ? (
        <>
          <div className="ds-group">
            {team.map((a, i) => (
              <span
                key={i}
                className="ds-face"
                title={a.name}
                style={{ backgroundPosition: (a.face % 5) * 25 + "% " + (a.face >= 5 ? 100 : 0) + "%" }}
              />
            ))}
          </div>
          <h1>{team.length === 1 ? team[0].name : t("팀 회의", "Team review")}</h1>
          <strong>{team.length === 1 ? team[0].role : team.map((a) => a.name).join(" · ")}</strong>
          <p>
            {t(
              "검토 지침을 초안에 담았습니다. 내용을 확인하고 직접 보내세요.",
              "Review the draft below. You decide what to send.",
            )}
          </p>
        </>
      ) : (
        <>
          <div className="ds-monogram">
            <i />
          </div>
          <h1>
            {hello.due
              ? t("그 판단, 어떻게 됐어요?", "How did that call turn out?")
              : t("뭐가 마음에 걸려요?", "What’s on your mind?")}
          </h1>
          {hello.due ? (
            <p>{hello.text}</p>
          ) : (
            <p>
              {t(
                "판단의 근거와 그 생각을 바꿀 조건을 함께 검토하세요.",
                "Consider the evidence for your view and what might change it.",
              )}
            </p>
          )}
        </>
      )}
      <button
        className={join ? "btn is-yellow" : "talk-live"}
        aria-label={join ? undefined : t("말하기", "Talk")}
        onClick={join ? connect : startVoice}
        disabled={signedIn && ready !== true}
      >
        {join ? (
          t("시작하기", "Get started")
        ) : (
          <>
            <IconWave size={20} />
            {t("음성 대화", "Voice chat")}
          </>
        )}
      </button>
      {due > 0 && (
        <button className="review-due" onClick={review}>
          {t(`다시 볼 판단 ${due}건`, `${due} decisions to revisit`)}
        </button>
      )}
      {signedIn && !ready && (
        <small role="status">
          {ready === null
            ? t("연결 확인 중", "Connecting")
            : t("지금은 AI에 연결할 수 없어요.", "AI is unavailable right now.")}
        </small>
      )}
    </div>
  );
}
