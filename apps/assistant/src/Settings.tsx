import { useState } from "react";
import { useApp } from "./app-context";
import { IconBell, IconBolt, IconPlus, IconShieldCheck, IconChevronRight, IconClock, IconGlobe, IconInfo, IconKey, IconLogout, IconMoon, IconShield, IconSnow, IconSpeaker, IconTrash, IconUser } from "./icons";
import { getLang, num, setLang, t, type Lang } from "./i18n";
import { short } from "./model";
import { timeLabel, type Profile } from "./Onboarding";
import { checks, checkupScore } from "./Checkup";
import { platform, promptInstall, useInstall } from "./install";
import { useStore, vaultStatus } from "./store";
import { setTheme, useTheme, type Theme } from "./theme";
import { Sheet, SheetHead, Toggle } from "./ui";

type Props = { profile: Profile; onProfile: (p: Profile) => void; onRestart: () => void; onClearChats: () => void };

const NOTIFY_DEFAULT = { briefing: true, risk: true, blocked: true, weekly: true };

export function Settings({ profile, onProfile, onRestart, onClearChats }: Props) {
  const s = useStore();
  const { go, toast, startTour } = useApp();
  const [sheet, setSheet] = useState<null | "name" | "time" | "level" | "reset" | "clear" | "about" | "install">(null);
  const install = useInstall();
  const score = checkupScore(checks(s));
  const [name, setName] = useState(profile.name);
  const notify = profile.notify ?? NOTIFY_DEFAULT;
  const set = (patch: Partial<Profile>) => onProfile({ ...profile, ...patch });
  const flip = (k: keyof typeof NOTIFY_DEFAULT) => set({ notify: { ...notify, [k]: !notify[k] } });
  const status = vaultStatus(s);
  const theme = useTheme();
  const level = { "": t("정하지 않음", "Not set"), new: t("처음이에요", "New"), mid: t("1~3년", "1 to 3 years"), pro: t("3년 이상", "Over 3 years") }[profile.experience];

  return (
    <div className="page">
      <button className="profile-card" onClick={() => setSheet("name")}>
        <span className="avatar big">{profile.name.slice(0, 1).toUpperCase()}</span>
        <span>
          <b>{profile.name}</b>
          <small>{profile.email || t("이메일 없이 사용 중", "No email on file")}</small>
        </span>
        <IconChevronRight size={18} />
      </button>

      <Group title={t("일반", "General")}>
        <Row icon={<IconGlobe size={19} />} label={t("언어", "Language")}>
          <div className="mini-seg" role="radiogroup" aria-label={t("언어", "Language")}>
            {(["ko", "en"] as Lang[]).map((l) => (
              <button key={l} role="radio" aria-checked={getLang() === l} className={getLang() === l ? "on" : ""} onClick={() => setLang(l)}>
                {l === "ko" ? "한국어" : "English"}
              </button>
            ))}
          </div>
        </Row>
        <Row icon={<IconMoon size={19} />} label={t("화면", "Appearance")}>
          <div className="mini-seg" role="radiogroup" aria-label={t("화면", "Appearance")}>
            {(
              [
                ["system", t("자동", "Auto")],
                ["light", t("밝게", "Light")],
                ["dark", t("어둡게", "Dark")],
              ] as [Theme, string][]
            ).map(([id, label]) => (
              <button key={id} role="radio" aria-checked={theme === id} className={theme === id ? "on" : ""} onClick={() => setTheme(id)}>
                {label}
              </button>
            ))}
          </div>
        </Row>
        <Row icon={<IconClock size={19} />} label={t("아침 브리핑", "Morning briefing")} onClick={() => setSheet("time")} value={timeLabel(profile.briefing)} />
        <Row icon={<IconUser size={19} />} label={t("설명 수준", "Explanation level")} onClick={() => setSheet("level")} value={level} />
        <Row icon={<IconSpeaker size={19} />} label={t("음성 대화에서 소리로 답하기", "Answer aloud in voice chat")}>
          <Toggle on={profile.voiceReply ?? true} onChange={() => set({ voiceReply: !(profile.voiceReply ?? true) })} label={t("소리로 답하기", "Answer aloud")} />
        </Row>
      </Group>

      <Group title={t("알림", "Notifications")}>
        <Row icon={<IconBell size={19} />} label={t("아침 브리핑", "Morning briefing")}>
          <Toggle on={notify.briefing} onChange={() => flip("briefing")} label={t("아침 브리핑 알림", "Morning briefing alerts")} />
        </Row>
        <Row icon={<IconBell size={19} />} label={t("청산 위험과 급변동", "Liquidation risk and big moves")}>
          <Toggle on={notify.risk} onChange={() => flip("risk")} label={t("위험 알림", "Risk alerts")} />
        </Row>
        <Row icon={<IconBell size={19} />} label={t("금고가 막은 요청", "Requests the vault refused")}>
          <Toggle on={notify.blocked} onChange={() => flip("blocked")} label={t("차단 알림", "Refusal alerts")} />
        </Row>
        <Row icon={<IconBell size={19} />} label={t("주간 매매 리포트", "Weekly trading report")}>
          <Toggle on={notify.weekly} onChange={() => flip("weekly")} label={t("주간 리포트 알림", "Weekly report alerts")} />
        </Row>
      </Group>

      <Group title={t("보안", "Security")}>
        <Row icon={<IconShieldCheck size={19} />} label={t("보안 점검", "Security checkup")} onClick={() => go("checkup")} value={t(`${score}점`, `${score} / 100`)} />
        <Row icon={<IconShield size={19} />} label={t("내 금고", "My vault")} onClick={() => go("rules")} value={`${status.label} · ${short(s.vault.address)}`} />
        <Row icon={<IconShield size={19} />} label={t("하루 한도", "Daily limit")} onClick={() => go("rules")} value={`${num(s.vault.dailyLimit)} USDC`} />
        <Row icon={<IconSnow size={19} />} label={t("긴급 정지", "Emergency freeze")} onClick={() => go("rules")} value={s.vault.paused ? t("정지됨", "Frozen") : t("꺼짐", "Off")} />
        <Row icon={<IconKey size={19} />} label={t("이 기기의 서명 키", "This device's signing key")} value={t("안전 영역에 보관", "In secure enclave")} />
        <Row icon={<IconShield size={19} />} label={t("방어 테스트", "Attack lab")} onClick={() => go("lab")} value={t("직접 공격해 보기", "Try to break it")} />
      </Group>

      <Group title={t("데이터", "Data")}>
        <Row icon={<IconTrash size={19} />} label={t("모든 대화 지우기", "Delete all chats")} onClick={() => setSheet("clear")} />
        <Row icon={<IconLogout size={19} />} label={t("처음부터 다시 설정", "Start over")} onClick={() => setSheet("reset")} danger />
      </Group>

      <Group title={t("앱", "App")}>
        <Row
          icon={<IconPlus size={19} />}
          label={t("홈 화면에 추가", "Add to Home Screen")}
          value={install === "installed" ? t("설치됨", "Installed") : t("앱처럼 열기", "Open like an app")}
          onClick={
            install === "installed"
              ? undefined
              : () => {
                  if (install === "ready") void promptInstall().then((ok) => ok && toast(t("홈 화면에 추가했어요", "Added to your Home Screen")));
                  else setSheet("install");
                }
          }
        />
        <Row icon={<IconBolt size={19} />} label={t("3분 둘러보기", "3-minute tour")} onClick={startTour} value={t("다시 보기", "Replay")} />
      </Group>

      <Group title={t("정보", "About")}>
        <Row icon={<IconInfo size={19} />} label={t("Banns 정보", "About Banns")} onClick={() => setSheet("about")} value="0.9.0" />
      </Group>

      <p className="fine center">{t("Banns는 투자 조언을 하지 않아요. 결정과 책임은 본인에게 있어요.", "Banns does not give investment advice. Decisions are yours.")}</p>

      {sheet === "name" && (
        <Sheet label={t("이름 바꾸기", "Change name")} onClose={() => setSheet(null)}>
          <SheetHead title={t("이름 바꾸기", "Change name")} onClose={() => setSheet(null)} />
          <form
            className="ob-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (!name.trim()) return;
              set({ name: name.trim() });
              setSheet(null);
              toast(t("이름을 바꿨어요", "Name updated"));
            }}
          >
            <input className="ob-input" autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={20} aria-label={t("이름", "Name")} />
            <button className="btn-dark wide" disabled={!name.trim()}>
              {t("저장", "Save")}
            </button>
          </form>
        </Sheet>
      )}

      {sheet === "time" && (
        <Sheet label={t("브리핑 시간", "Briefing time")} onClose={() => setSheet(null)}>
          <SheetHead title={t("언제 먼저 말을 걸까요?", "When should I speak first?")} onClose={() => setSheet(null)} />
          <div className="pick-list" role="radiogroup">
            {["07:00", "08:00", "09:00", "12:00", "21:00"].map((x) => (
              <button
                key={x}
                role="radio"
                aria-checked={profile.briefing === x}
                className={profile.briefing === x ? "on" : ""}
                onClick={() => {
                  set({ briefing: x });
                  setSheet(null);
                }}
              >
                {timeLabel(x)}
              </button>
            ))}
          </div>
        </Sheet>
      )}

      {sheet === "level" && (
        <Sheet label={t("설명 수준", "Explanation level")} onClose={() => setSheet(null)}>
          <SheetHead title={t("얼마나 쉽게 설명할까요?", "How simply should I explain?")} onClose={() => setSheet(null)} />
          <div className="pick-list" role="radiogroup">
            {(
              [
                ["new", t("용어부터 쉽게", "From the basics")],
                ["mid", t("핵심만", "Key points only")],
                ["pro", t("숫자와 근거 위주", "Numbers and evidence")],
              ] as [Profile["experience"], string][]
            ).map(([id, label]) => (
              <button
                key={id}
                role="radio"
                aria-checked={profile.experience === id}
                className={profile.experience === id ? "on" : ""}
                onClick={() => {
                  set({ experience: id });
                  setSheet(null);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </Sheet>
      )}

      {sheet === "clear" && (
        <Confirm
          title={t("모든 대화를 지울까요?", "Delete all chats?")}
          body={t("대화만 지워져요. 규칙과 활동 기록은 그대로 남아요.", "Only chats are deleted. Rules and activity stay.")}
          cta={t("지우기", "Delete")}
          onClose={() => setSheet(null)}
          onYes={() => {
            onClearChats();
            setSheet(null);
          }}
        />
      )}
      {sheet === "reset" && (
        <Confirm
          title={t("처음부터 다시 설정할까요?", "Start over?")}
          body={t("이 기기에 저장된 프로필, 대화, 연결 상태가 지워져요.", "The profile, chats and connections stored on this device will be removed.")}
          cta={t("다시 설정", "Start over")}
          onClose={() => setSheet(null)}
          onYes={onRestart}
        />
      )}
      {sheet === "install" && (
        <Sheet label={t("홈 화면에 추가", "Add to Home Screen")} onClose={() => setSheet(null)}>
          <SheetHead title={t("홈 화면에 추가", "Add to Home Screen")} onClose={() => setSheet(null)} lead={<span className="vault-gem" aria-hidden="true" />} />
          <p className="sheet-sub">{t("주소창 없이 앱처럼 열리고, 한 번 연 화면은 오프라인에서도 떠요.", "Opens full screen like an app, and screens you have opened load offline.")}</p>
          <ol className="steps-list">
            {(platform() === "ios"
              ? [t("Safari 아래쪽의 공유 버튼을 눌러요", "Tap the Share button at the bottom of Safari"), t("‘홈 화면에 추가’를 골라요", "Choose “Add to Home Screen”"), t("오른쪽 위 ‘추가’를 눌러요", "Tap “Add” in the top right")]
              : platform() === "android"
                ? [t("Chrome 오른쪽 위 메뉴(⋮)를 열어요", "Open the Chrome menu (⋮) in the top right"), t("‘앱 설치’ 또는 ‘홈 화면에 추가’를 골라요", "Choose “Install app” or “Add to Home screen”"), t("‘설치’를 눌러요", "Tap “Install”")]
                : [t("주소창 오른쪽의 설치 아이콘을 눌러요", "Click the install icon at the right of the address bar"), t("‘설치’를 눌러요", "Click “Install”"), t("아이콘이 안 보이면 브라우저 메뉴의 ‘앱 설치’를 찾아요", "No icon? Look for “Install app” in the browser menu")]
            ).map((line, i) => (
              <li key={line}>
                <i>{i + 1}</i>
                {line}
              </li>
            ))}
          </ol>
          <button className="btn is-yellow wide" onClick={() => setSheet(null)}>
            {t("알겠어요", "Got it")}
          </button>
        </Sheet>
      )}

      {sheet === "about" && (
        <Sheet label={t("Banns 정보", "About Banns")} onClose={() => setSheet(null)}>
          <SheetHead title="Banns" onClose={() => setSheet(null)} lead={<span className="vault-gem" aria-hidden="true" />} />
          <p className="sheet-sub">{t("내가 말로 정한 규칙을, 체인이 대신 지켜주는 AI 비서.", "The AI assistant whose rules are kept by the chain, not by the AI.")}</p>
          <dl className="kv">
            <div>
              <dt>{t("버전", "Version")}</dt>
              <dd>0.9.0</dd>
            </div>
            <div>
              <dt>{t("네트워크", "Network")}</dt>
              <dd>BNB Chain</dd>
            </div>
            <div>
              <dt>{t("금고 컨트랙트", "Vault contract")}</dt>
              <dd>BannsVault.sol</dd>
            </div>
            <div>
              <dt>{t("데이터", "Data")}</dt>
              <dd>{t("미리보기 빌드 · 모의 데이터", "Preview build · mock data")}</dd>
            </div>
            <div>
              <dt>{t("오픈소스", "Open source")}</dt>
              <dd>Pretendard (OFL) · web3icons (MIT)</dd>
            </div>
          </dl>
          <button className="btn-dark wide" onClick={() => setSheet(null)}>
            {t("확인", "OK")}
          </button>
        </Sheet>
      )}
    </div>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="set-group">
      <h2>{title}</h2>
      <div className="set-list">{children}</div>
    </section>
  );
}

function Row({ icon, label, value, onClick, children, danger }: { icon: React.ReactNode; label: string; value?: string; onClick?: () => void; children?: React.ReactNode; danger?: boolean }) {
  const body = (
    <>
      <span className="set-icon">{icon}</span>
      <span className="set-label">{label}</span>
      {value && <span className="set-value">{value}</span>}
      {children}
      {onClick && <IconChevronRight size={16} className="set-chev" />}
    </>
  );
  return onClick ? (
    <button className={`set-row${danger ? " is-danger" : ""}`} onClick={onClick}>
      {body}
    </button>
  ) : (
    <div className="set-row">{body}</div>
  );
}

function Confirm({ title, body, cta, onClose, onYes }: { title: string; body: string; cta: string; onClose: () => void; onYes: () => void }) {
  return (
    <Sheet label={title} onClose={onClose}>
      <SheetHead title={title} onClose={onClose} />
      <p className="sheet-sub">{body}</p>
      <div className="sheet-actions">
        <button className="btn-ghost" onClick={onClose}>
          {t("취소", "Cancel")}
        </button>
        <button className="btn-dark is-danger" onClick={onYes}>
          {cta}
        </button>
      </div>
    </Sheet>
  );
}
