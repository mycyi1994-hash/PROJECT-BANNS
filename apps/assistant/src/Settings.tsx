import { useEffect, useState } from "react";
import { call, useSession } from "./server";
import { remote } from "./night/client";
import { IconChevronRight } from "./icons";
import { getLang, setLang, t, type Lang } from "./i18n";
import type { Profile } from "./Onboarding";
import { setTheme, useTheme, type Theme } from "./theme";
import { Segmented, Sheet, SheetHead, Toggle } from "./ui";

export function Settings({ profile, onProfile, onClearChats }: { profile: Profile; onProfile: (p: Profile) => void; onClearChats: () => void }) {
  const signed = useSession();
  const [sheet, setSheet] = useState<null | "clear" | "about">(null);
  const theme = useTheme(), aloud = profile.voiceReply ?? true;
  return (
    <div className="page">
      <Group>
        <Row label={t("언어", "Language")}>
          <Segmented<Lang> label={t("언어", "Language")} value={getLang()} onChange={setLang} options={[["ko", "한국어"], ["en", "English"]]} />
        </Row>
        <Row label={t("화면", "Appearance")}>
          <Segmented<Theme> label={t("화면", "Appearance")} value={theme} onChange={setTheme} options={[["system", t("자동", "Auto")], ["light", t("밝게", "Light")], ["dark", t("어둡게", "Dark")]]} />
        </Row>
        <Row label={t("반스 목소리", "Banns speaks")}>
          <Toggle on={aloud} onChange={() => onProfile({ ...profile, voiceReply: !aloud })} label={t("반스 목소리", "Banns speaks")} />
        </Row>
        <Row label={t("만든 도구", "Credits")} onClick={() => setSheet("about")} />
        <Row label={t("모든 대화 지우기", "Delete all chats")} onClick={() => setSheet("clear")} danger />
      </Group>
      {remote && signed && <Memories />}
      {sheet === "clear" && <Sheet label={t("대화를 지울까요?", "Delete all chats?")} onClose={() => setSheet(null)}>
        <SheetHead title={t("대화를 지울까요?", "Delete all chats?")} onClose={() => setSheet(null)} />
        <div className="sheet-actions">
          <button className="btn-ghost" onClick={() => setSheet(null)}>{t("취소", "Cancel")}</button>
          <button className="btn-dark is-danger" onClick={() => { onClearChats(); setSheet(null); }}>{t("지우기", "Delete")}</button>
        </div>
      </Sheet>}
      {sheet === "about" && <Sheet label={t("만든 도구", "Credits")} onClose={() => setSheet(null)}>
        <SheetHead title={t("만든 도구", "Credits")} onClose={() => setSheet(null)} />
        <div className="rows credits">{["Claude", "ElevenLabs", "Aster", "Pretendard (OFL)", "web3icons (MIT)"].map((x) => <p key={x}>{x}</p>)}</div>
      </Sheet>}
    </div>
  );
}

function Group({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <section className="set-group">
      {title && <h2>{title}</h2>}
      <div className="set-list">{children}</div>
    </section>
  );
}

function Row({ label, value, onClick, children, danger }: { label: string; value?: string; onClick?: () => void; children?: React.ReactNode; danger?: boolean }) {
  const body = (
    <>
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

function Memories() {
  const [items, setItems] = useState<{ id: number; body: string }[]>();
  const [error, setError] = useState(false);
  useEffect(() => {
    call("me/memories").then(r => setItems(r.memories)).catch(() => setError(true));
  }, []);
  if (!items?.length && !error) return null;
  return <Group title={t("기억", "Memories")}>
    {items?.map(m => <Row key={m.id} label={m.body}
      value={t("삭제", "Delete")} onClick={async () => {
        if (!window.confirm(t("이 기억을 삭제할까요?", "Delete this memory?"))) return;
        try {
          const r = await call("me/memories/delete", { id: m.id });
          if (r.deleted) setItems(list => list?.filter(x => x.id !== m.id));
        } catch { setError(true); }
      }} />)}
    {error && <p role="alert">{t("요청을 완료하지 못했어요.", "Request failed.")}</p>}
  </Group>;
}
