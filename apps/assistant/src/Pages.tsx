import { useEffect, useState } from "react";
import { companions, type Task } from "./data";
import type { Profile } from "./Onboarding";
import { Character } from "./Character";
import { IconPlus, IconTrash, IconX } from "./icons";

function Toggle({ on, onChange, label }: { on: boolean; onChange: () => void; label: string }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} className={`toggle${on ? " is-on" : ""}`} onClick={onChange}>
      <span />
    </button>
  );
}

export function TasksPage({
  tasks,
  onToggle,
  onAdd,
  onDelete,
}: {
  tasks: Task[];
  onToggle: (id: string) => void;
  onAdd: (title: string) => void;
  onDelete: (id: string) => void;
}) {
  const [draft, setDraft] = useState("");
  return (
    <div className="page">
      <div className="page-head">
        <h1>예약 작업</h1>
        <p className="muted">정해진 시간이나 조건이 되면 먼저 말을 걸어요.</p>
      </div>
      <form
        className="add-row"
        onSubmit={(e) => {
          e.preventDefault();
          if (!draft.trim()) return;
          onAdd(draft.trim());
          setDraft("");
        }}
      >
        <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="예: 매일 아침 9시에 환율 알려줘" aria-label="새 작업" />
        <button className="btn-dark" type="submit" disabled={!draft.trim()}>
          <IconPlus size={18} /> 추가
        </button>
      </form>
      <ul className="task-list">
        {tasks.map((t) => (
          <li key={t.id} className={t.on ? "" : "is-off"}>
            <div className="task-main">
              <div className="task-title">{t.title}</div>
              <div className="task-sub">
                {t.schedule} · 다음 실행 {t.next}
              </div>
            </div>
            <button className="icon-btn" aria-label={`${t.title} 삭제`} onClick={() => onDelete(t.id)}>
              <IconTrash size={18} />
            </button>
            <Toggle on={t.on} onChange={() => onToggle(t.id)} label={`${t.title} 켜기`} />
          </li>
        ))}
      </ul>
    </div>
  );
}

export function CompanionsPage({ onOpen }: { onOpen: (id: string) => void }) {
  return (
    <div className="page">
      <div className="page-head">
        <h1>컴패니언</h1>
        <p className="muted">얼굴을 보며 말로 대화해요. 성격마다 말투와 관심사가 달라요.</p>
      </div>
      <div className="comp-grid">
        {companions.map((c) => (
          <button key={c.id} className="comp-card" onClick={() => onOpen(c.id)}>
            <div className="comp-stage" style={{ background: `linear-gradient(180deg, ${c.bg[0]}, ${c.bg[1]})` }}>
              <Character color={c.color} size={130} />
            </div>
            <div className="comp-info">
              <b>{c.name}</b>
              <span>{c.role}</span>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

type Settings = {
  voice: string;
  dailyLimit: number;
  alwaysNew: boolean;
  cooldown: boolean;
  history: boolean;
  proactive: boolean;
};

export function SettingsModal({ onClose, profile, onRestart }: { onClose: () => void; profile?: Profile; onRestart?: () => void }) {
  const [s, setS] = useState<Settings>({
    voice: "차분한",
    dailyLimit: profile?.dailyLimit ?? 500,
    alwaysNew: true,
    cooldown: true,
    history: true,
    proactive: true,
  });
  const [tab, setTab] = useState<"general" | "approval" | "privacy">("general");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS((x) => ({ ...x, [k]: v }));

  return (
    <div className="modal-scrim" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="설정" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>설정</h2>
          <button className="round-btn" aria-label="닫기" onClick={onClose}>
            <IconX />
          </button>
        </div>
        <div className="modal-body">
          <nav className="modal-tabs">
            <button className={tab === "general" ? "on" : ""} onClick={() => setTab("general")}>
              일반
            </button>
            <button className={tab === "approval" ? "on" : ""} onClick={() => setTab("approval")}>
              승인 규칙
            </button>
            <button className={tab === "privacy" ? "on" : ""} onClick={() => setTab("privacy")}>
              개인정보
            </button>
          </nav>
          <div className="modal-panel">
            {tab === "general" && (
              <>
                <Row title="목소리" sub="음성 대화와 읽어주기에 쓰여요">
                  <select value={s.voice} onChange={(e) => set("voice", e.target.value)}>
                    <option>차분한</option>
                    <option>밝은</option>
                    <option>낮은</option>
                  </select>
                </Row>
                <Row title="먼저 말 걸기" sub="중요한 일정이 있으면 먼저 알려줘요">
                  <Toggle on={s.proactive} onChange={() => set("proactive", !s.proactive)} label="먼저 말 걸기" />
                </Row>
                <Row title="언어" sub="한국어">
                  <span className="muted">한국어</span>
                </Row>
                {profile && (
                  <Row title="투자 성향" sub={`${profile.experience || "미설정"} · ${profile.assets.join(", ") || "자산 미설정"} · 브리핑 ${profile.briefing}`}>
                    {onRestart && (
                      <button className="btn-ghost small" onClick={onRestart}>
                        처음부터 다시
                      </button>
                    )}
                  </Row>
                )}
              </>
            )}
            {tab === "approval" && (
              <>
                <Row title="하루 송금 한도" sub="이 금액을 넘으면 실행 자체가 막혀요">
                  <div className="stepper">
                    <button onClick={() => set("dailyLimit", Math.max(0, s.dailyLimit - 100))} aria-label="줄이기">
                      −
                    </button>
                    <span>{s.dailyLimit} USDC</span>
                    <button onClick={() => set("dailyLimit", s.dailyLimit + 100)} aria-label="늘리기">
                      +
                    </button>
                  </div>
                </Row>
                <Row title="처음 보내는 주소는 항상 승인" sub="한도 안이어도 물어봐요">
                  <Toggle on={s.alwaysNew} onChange={() => set("alwaysNew", !s.alwaysNew)} label="처음 보내는 주소 승인" />
                </Row>
                <Row title="손실 직후 30분 멈춤" sub="손실이 난 직후 새 주문은 한 번 더 확인해요">
                  <Toggle on={s.cooldown} onChange={() => set("cooldown", !s.cooldown)} label="손실 직후 멈춤" />
                </Row>
              </>
            )}
            {tab === "privacy" && (
              <>
                <Row title="대화 기록 저장" sub="끄면 모든 대화가 비공개 채팅처럼 지워져요">
                  <Toggle on={s.history} onChange={() => set("history", !s.history)} label="대화 기록 저장" />
                </Row>
                <Row title="모든 대화 삭제" sub="되돌릴 수 없어요">
                  <button className="btn-danger">삭제</button>
                </Row>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function Row({ title, sub, children }: { title: string; sub: string; children: React.ReactNode }) {
  return (
    <div className="set-row">
      <div>
        <div className="set-title">{title}</div>
        <div className="set-sub">{sub}</div>
      </div>
      {children}
    </div>
  );
}
