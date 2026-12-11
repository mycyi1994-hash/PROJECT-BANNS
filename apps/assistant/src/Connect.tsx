import { useState } from "react";
import { useApp } from "./app-context";
import { IconCheck, IconChevronLeft, IconChevronRight, IconLock, IconPlus, IconShield } from "./icons";
import { ago, num, t, tx, usd } from "./i18n";
import type { Venue } from "./model";
import { useStore, vaultStatus } from "./store";
import { Logo, Sheet, SheetHead } from "./ui";

type Kind = Venue["kind"];
type Access = "read" | "trade";

export function ConnectPage() {
  const s = useStore();
  const { toast, go } = useApp();
  const [open, setOpen] = useState<Venue | null>(null);
  const [vault, setVault] = useState(false);
  const mine = s.venues.filter((v) => v.connected);
  const rest = (kinds: Kind[]) => s.venues.filter((v) => !v.connected && kinds.includes(v.kind));
  const status = vaultStatus(s);

  const row = (v: Venue) => (
    <li key={v.id}>
      <button className="venue" onClick={() => setOpen(v)}>
        <Logo id={v.id} />
        <span className="venue-text">
          <b>{tx(v.name)}</b>
          {v.connected ? (
            <small className="synced">
              {v.connected.detail && `${v.connected.detail} · `}
              {t(`${ago(v.connected.at, s.now)} 동기화`, `Synced ${ago(v.connected.at, s.now)}`)}
            </small>
          ) : (
            <small>{tx(v.note)}</small>
          )}
        </span>
        {v.connected ? (
          <span className={`access access-${v.connected.access}`}>{v.connected.access === "read" ? t("읽기 전용", "Read only") : t("주문 가능", "Can trade")}</span>
        ) : (
          <span className="add" aria-hidden="true">
            <IconPlus size={16} />
          </span>
        )}
      </button>
    </li>
  );

  const groups: [string, Venue[]][] = [
    [t("내 계정", "My accounts"), mine],
    [t("거래소", "Exchanges"), rest(["cex"])],
    [t("탈중앙 거래소 · 지갑", "DEXs · Wallets"), rest(["dex", "wallet"])],
  ];

  return (
    <div className="page">
      <div className="connect-head">
        <div>
          <h1>{t("연결", "Connect")}</h1>
          <p className="muted">{t(`계정 ${mine.length}개 · ${usd(s.total, 0)} 추적 중`, `${mine.length} accounts · tracking ${usd(s.total, 0)}`)}</p>
        </div>
        <button className={`vault-chip is-${status.tone}`} onClick={() => setVault(true)}>
          <span className="vault-gem" aria-hidden="true" />
          {t("금고", "Vault")}
          <i aria-hidden="true" />
        </button>
      </div>

      {groups
        .filter(([, list]) => list.length)
        .map(([label, list]) => (
          <section key={label} className="venue-group">
            <h2>{label}</h2>
            <ul className="venues">{list.map(row)}</ul>
          </section>
        ))}

      <p className="fine center">
        <IconLock size={13} /> {t("어느 거래소든 출금 권한은 받지 않아요", "Banns never takes withdrawal permission, on any exchange")}
      </p>

      {vault && (
        <VaultSheet
          connected={mine.length}
          onClose={() => setVault(false)}
          onRules={() => {
            setVault(false);
            go("rules");
          }}
        />
      )}
      {open && (
        <ConnectSheet
          venue={open}
          onClose={() => setOpen(null)}
          onDone={(next, msg, logTitle) => {
            s.setVenues(s.venues.map((v) => (v.id === next.id ? next : v)));
            if (logTitle) s.log({ kind: "connect", title: logTitle, detail: next.connected ? (next.connected.access === "read" ? ["읽기 전용 · 출금 권한 없음", "Read only · no withdrawal permission"] : ["주문 가능 · 출금 권한 없음", "Can trade · no withdrawal permission"]) : ["저장된 키를 지웠어요", "Stored key deleted"] });
            setOpen(null);
            toast(msg);
          }}
        />
      )}
    </div>
  );
}

function VaultSheet({ connected, onClose, onRules }: { connected: number; onClose: () => void; onRules: () => void }) {
  const s = useStore();
  const status = vaultStatus(s);
  return (
    <Sheet label={t("Banns 금고", "Banns vault")} onClose={onClose}>
      <div className="vault-hero">
        <span className="vault-gem big" aria-hidden="true" />
        <b>{t("Banns 금고", "Banns vault")}</b>
        <small className={`status is-${status.tone}`}>
          <i aria-hidden="true" /> {status.label}
        </small>
      </div>
      <div className="vault-stats">
        <div>
          <b>{num(s.vault.dailyLimit)}</b>
          <span>{t("하루 한도 USDC", "Daily limit USDC")}</span>
        </div>
        <div>
          <b>{s.rules.length}</b>
          <span>{t("내 규칙", "My rules")}</span>
        </div>
        <div>
          <b>{connected}</b>
          <span>{t("연결된 계정", "Accounts")}</span>
        </div>
      </div>
      <ul className="promises">
        <li>
          <span>
            <IconShield size={18} />
          </span>
          <div>
            <b>{t("출금 권한은 받지 않아요", "No withdrawal permission, ever")}</b>
            <small>{t("어떤 경우에도 돈이 거래소 밖으로 나가지 않아요.", "Money cannot leave your exchange through Banns.")}</small>
          </div>
        </li>
        <li>
          <span>
            <IconCheck size={18} />
          </span>
          <div>
            <b>{t("주문은 매번 내 승인을 받아요", "Every order needs your approval")}</b>
            <small>{t("되돌릴 수 없는 일은 길게 눌러 서명해야 실행돼요.", "Anything irreversible needs a long press to sign.")}</small>
          </div>
        </li>
        <li>
          <span>
            <i className="vault-gem tiny" />
          </span>
          <div>
            <b>{t("한도와 규칙은 체인이 지켜요", "Limits and rules are kept on-chain")}</b>
            <small>{t("AI가 속거나 해킹당해도 금고가 주문을 막아요.", "Even if the AI is fooled or hacked, the vault refuses.")}</small>
          </div>
        </li>
      </ul>
      <div className="sheet-actions">
        <button className="btn-ghost" onClick={onClose}>
          {t("닫기", "Close")}
        </button>
        <button className="btn-dark" onClick={onRules}>
          {t("내 규칙 보기", "See my rules")} <IconChevronRight size={16} />
        </button>
      </div>
    </Sheet>
  );
}

function ConnectSheet({ venue, onClose, onDone }: { venue: Venue; onClose: () => void; onDone: (v: Venue, msg: string, logTitle?: [string, string]) => void }) {
  const [step, setStep] = useState<"access" | "key" | "checking">("access");
  const [access, setAccess] = useState<Access>(venue.connected?.access ?? "read");
  const [key, setKey] = useState("");
  const [secret, setSecret] = useState("");
  const [withdraw, setWithdraw] = useState(false);
  const [check, setCheck] = useState(0);
  const isCex = venue.kind === "cex";
  const name = tx(venue.name);

  const checks = isCex
    ? [t("키 형식 확인", "Key format"), t("읽기 권한 확인", "Read permission"), t("출금 권한이 꺼져 있는지 확인", "Withdrawal permission is off")]
    : [t("지갑 서명 확인", "Wallet signature"), t("BNB Chain 금고와 연결", "Linking to your vault on BNB Chain"), t("잔고 불러오기", "Loading balances")];

  // Keys typed here are never stored or sent in this build; only the connection state is kept.
  const finish = () => {
    setStep("checking");
    checks.forEach((_, i) => window.setTimeout(() => setCheck(i + 1), 450 * (i + 1)));
    window.setTimeout(
      () =>
        onDone(
          { ...venue, connected: { access, detail: isCex ? "" : "0x3f…9a2c", at: Date.now() } },
          t(`${name} 연결 완료. 최근 90일 기록을 불러오고 있어요.`, `${name} connected. Loading the last 90 days.`),
          [`${name} 연결`, `Connected ${name}`],
        ),
      450 * checks.length + 500,
    );
  };

  return (
    <Sheet label={t(`${name} 연결`, `Connect ${name}`)} onClose={onClose}>
      <SheetHead
        title={venue.connected ? t(`${name} 관리`, `Manage ${name}`) : t(`${name} 연결`, `Connect ${name}`)}
        onClose={onClose}
        lead={
          step === "key" ? (
            <button className="round-btn small" aria-label={t("뒤로", "Back")} onClick={() => setStep("access")}>
              <IconChevronLeft size={18} />
            </button>
          ) : (
            <Logo id={venue.id} size={36} />
          )
        }
      />

      {step === "checking" && (
        <ol className="run-steps in-sheet" aria-live="polite">
          {checks.map((c, i) => (
            <li key={c} className={i < check ? "is-done" : i === check ? "is-now" : ""}>
              <span className="run-dot">{i < check ? <IconCheck size={13} /> : null}</span>
              {c}
            </li>
          ))}
        </ol>
      )}

      {step === "access" && (
        <>
          <p className="sheet-sub">{t("Banns에 줄 권한을 골라주세요", "Choose what Banns may do")}</p>
          <div className="ob-choices" role="radiogroup">
            {(
              [
                ["read", t("읽기만", "Read only"), t("잔고·포지션·체결 기록을 봐요", "Sees balances, positions and fills")],
                ["trade", t("주문까지", "Read and trade"), t("말로 주문하고, 매번 승인해요", "Order by voice, approve every time")],
              ] as [Access, string, string][]
            ).map(([a, label, note]) => (
              <button key={a} role="radio" aria-checked={access === a} className={`ob-choice${access === a ? " is-on" : ""}`} onClick={() => setAccess(a)}>
                <span>
                  <b>
                    {label}
                    {a === "read" && <em className="rec">{t("추천", "Recommended")}</em>}
                  </b>
                  <small>{note}</small>
                </span>
                <span className="ob-radio">{access === a && <IconCheck size={14} />}</span>
              </button>
            ))}
            <div className="ob-choice is-locked" aria-disabled="true">
              <span>
                <b>{t("출금", "Withdraw")}</b>
                <small>{t("항상 꺼져 있어요", "Always off")}</small>
              </span>
              <span className="lock">
                <IconLock size={13} /> {t("잠김", "Locked")}
              </span>
            </div>
          </div>
          {venue.connected ? (
            <div className="sheet-actions">
              <button
                className="btn-ghost danger-text"
                onClick={() => onDone({ ...venue, connected: undefined }, t(`${name} 연결을 끊었어요. 저장된 키도 지웠어요.`, `${name} disconnected. The stored key was deleted.`), [`${name} 연결 해제`, `Disconnected ${name}`])}
              >
                {t("연결 끊기", "Disconnect")}
              </button>
              <button className="btn-dark" onClick={() => onDone({ ...venue, connected: { ...venue.connected!, access } }, t("권한을 바꿨어요.", "Permission updated."))}>
                {t("저장", "Save")}
              </button>
            </div>
          ) : (
            <button className="btn-dark wide" onClick={() => (isCex ? setStep("key") : finish())}>
              {isCex ? t("다음", "Next") : t("지갑으로 서명하기", "Sign with wallet")}
            </button>
          )}
        </>
      )}

      {step === "key" && (
        <form
          className="ob-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (key && secret && withdraw) finish();
          }}
        >
          <ol className="key-steps">
            <li>{t(`${name}에서 API 관리 화면을 열어요`, `Open API Management on ${name}`)}</li>
            <li>
              {access === "read"
                ? t("읽기 권한만 켜고, 출금은 끈 채로 키를 만들어요", "Create a key with read only, withdrawals off")
                : t("읽기와 거래 권한만 켜고, 출금은 끈 채로 키를 만들어요", "Create a key with read and trade, withdrawals off")}
            </li>
            <li>{t("아래에 붙여넣어요", "Paste it below")}</li>
          </ol>
          <label className="ob-label" htmlFor="api-key">
            {t("API 키", "API key")}
          </label>
          <input id="api-key" className="ob-input" value={key} onChange={(e) => setKey(e.target.value)} placeholder={t("붙여넣기", "Paste")} autoComplete="off" />
          <label className="ob-label" htmlFor="api-secret">
            {t("시크릿 키", "Secret key")}
          </label>
          <input id="api-secret" className="ob-input" type="password" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder={t("붙여넣기", "Paste")} autoComplete="off" />
          <label className="check">
            <input type="checkbox" checked={withdraw} onChange={(e) => setWithdraw(e.target.checked)} />
            <span>{t("출금 권한을 끈 키예요", "Withdrawals are off for this key")}</span>
          </label>
          <button className="btn-dark wide" disabled={!key || !secret || !withdraw}>
            {t("연결하기", "Connect")}
          </button>
        </form>
      )}
    </Sheet>
  );
}
