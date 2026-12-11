import { useEffect, useState } from "react";
import { IconCheck, IconChevronLeft, IconPlus, IconShield, IconX } from "./icons";
import { logos, type LogoId } from "./logos";

type Kind = "cex" | "wallet" | "dex";
type Access = "read" | "trade";

export type Venue = {
  id: LogoId;
  name: string;
  kind: Kind;
  note: string;
  connected?: { access: Access; detail: string; synced: string };
};

export const seedVenues: Venue[] = [
  { id: "binance", name: "Binance", kind: "cex", note: "현물 · 선물", connected: { access: "read", detail: "", synced: "2분 전" } },
  { id: "metamask", name: "MetaMask", kind: "wallet", note: "BNB Chain", connected: { access: "trade", detail: "0x3f…9a2c", synced: "방금" } },
  { id: "bybit", name: "Bybit", kind: "cex", note: "현물 · 선물" },
  { id: "okx", name: "OKX", kind: "cex", note: "현물 · 선물" },
  { id: "upbit", name: "업비트", kind: "cex", note: "원화 현물" },
  { id: "bithumb", name: "빗썸", kind: "cex", note: "원화 현물" },
  { id: "pancake", name: "PancakeSwap", kind: "dex", note: "BNB Chain" },
  { id: "hyperliquid", name: "Hyperliquid", kind: "dex", note: "선물" },
];

function Logo({ id, size = 40 }: { id: LogoId; size?: number }) {
  return <img className="logo" src={logos[id]} width={size} height={size} alt="" />;
}

type Props = {
  venues: Venue[];
  onChange: (v: Venue[]) => void;
  onToast: (t: string) => void;
};

export function ConnectPage({ venues, onChange, onToast }: Props) {
  const [open, setOpen] = useState<Venue | null>(null);
  const [vault, setVault] = useState(false);
  const mine = venues.filter((v) => v.connected);
  const rest = (kinds: Kind[]) => venues.filter((v) => !v.connected && kinds.includes(v.kind));

  const row = (v: Venue) => (
    <li key={v.id}>
      <button className="venue" onClick={() => setOpen(v)}>
        <Logo id={v.id} />
        <span className="venue-text">
          <b>{v.name}</b>
          {v.connected ? (
            <small className="synced">
              {v.connected.detail && `${v.connected.detail} · `}
              {v.connected.synced} 동기화
            </small>
          ) : (
            <small>{v.note}</small>
          )}
        </span>
        {v.connected ? (
          <span className={`access access-${v.connected.access}`}>{v.connected.access === "read" ? "읽기 전용" : "주문 가능"}</span>
        ) : (
          <span className="add" aria-hidden="true">
            <IconPlus size={16} />
          </span>
        )}
      </button>
    </li>
  );

  const groups: [string, Venue[]][] = [
    ["내 계정", mine],
    ["거래소", rest(["cex"])],
    ["탈중앙 거래소 · 지갑", rest(["dex", "wallet"])],
  ];

  return (
    <div className="page">
      <div className="connect-head">
        <h1>연결</h1>
        <button className="vault-chip" onClick={() => setVault(true)}>
          <span className="vault-gem" aria-hidden="true" />
          금고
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

      {vault && <VaultSheet connected={mine.length} onClose={() => setVault(false)} />}
      {open && (
        <ConnectSheet
          venue={open}
          onClose={() => setOpen(null)}
          onDone={(next, msg) => {
            onChange(venues.map((v) => (v.id === next.id ? next : v)));
            setOpen(null);
            onToast(msg);
          }}
        />
      )}
    </div>
  );
}

function useEscape(onClose: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
}

function VaultSheet({ connected, onClose }: { connected: number; onClose: () => void }) {
  useEscape(onClose);
  return (
    <div className="sheet-scrim" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label="Banns 금고" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grip" aria-hidden="true" />
        <div className="vault-hero">
          <span className="vault-gem big" aria-hidden="true" />
          <b>Banns 금고</b>
          <small>
            <i className="dot-on" aria-hidden="true" /> BNB Chain에서 지키는 중
          </small>
        </div>
        <div className="vault-stats">
          <div>
            <b>500</b>
            <span>하루 한도 USDC</span>
          </div>
          <div>
            <b>2</b>
            <span>내 규칙</span>
          </div>
          <div>
            <b>{connected}</b>
            <span>연결된 계정</span>
          </div>
        </div>
        <ul className="promises">
          <li>
            <span><IconShield size={18} /></span>
            <div>
              <b>출금 권한은 받지 않아요</b>
              <small>어떤 경우에도 돈이 밖으로 나가지 않아요.</small>
            </div>
          </li>
          <li>
            <span><IconCheck size={18} /></span>
            <div>
              <b>주문은 매번 내 승인을 받아요</b>
              <small>되돌릴 수 없는 일은 길게 눌러 확인해야 실행돼요.</small>
            </div>
          </li>
          <li>
            <span><i className="vault-gem tiny" /></span>
            <div>
              <b>한도와 규칙은 체인이 지켜요</b>
              <small>AI가 속거나 해킹당해도 금고가 주문을 막아요.</small>
            </div>
          </li>
        </ul>
        <button className="btn-dark wide" onClick={onClose}>
          확인
        </button>
      </div>
    </div>
  );
}

function ConnectSheet({
  venue,
  onClose,
  onDone,
}: {
  venue: Venue;
  onClose: () => void;
  onDone: (v: Venue, msg: string) => void;
}) {
  const [step, setStep] = useState<"access" | "key" | "checking">("access");
  const [access, setAccess] = useState<Access>(venue.connected?.access ?? "read");
  const [key, setKey] = useState("");
  const [secret, setSecret] = useState("");
  const [withdraw, setWithdraw] = useState(false);
  const isCex = venue.kind === "cex";

  useEscape(onClose);

  const finish = () => {
    setStep("checking");
    window.setTimeout(() => {
      onDone(
        {
          ...venue,
          connected: {
            access,
            detail: isCex ? "" : "0x3f…9a2c",
            synced: "방금",
          },
        },
        `${venue.name} 연결 완료. 최근 90일 기록을 불러오고 있어요.`,
      );
    }, 1400);
  };

  return (
    <div className="sheet-scrim" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={`${venue.name} 연결`} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grip" aria-hidden="true" />
        <div className="sheet-head">
          {step === "key" ? (
            <button className="round-btn small" aria-label="뒤로" onClick={() => setStep("access")}>
              <IconChevronLeft size={18} />
            </button>
          ) : (
            <Logo id={venue.id} size={36} />
          )}
          <b>{venue.connected ? `${venue.name} 관리` : `${venue.name} 연결`}</b>
          <button className="round-btn small" aria-label="닫기" onClick={onClose}>
            <IconX size={18} />
          </button>
        </div>

        {step === "checking" && (
          <div className="sheet-checking">
            <span className="spinner" aria-hidden="true" />
            <b>{isCex ? "키 권한을 확인하는 중" : "지갑 서명을 확인하는 중"}</b>
            <small>{isCex ? "출금 권한이 꺼져 있는지 확인해요" : "BNB Chain 금고와 연결하고 있어요"}</small>
          </div>
        )}

        {step === "access" && (
          <>
            <p className="sheet-sub">Banns에 줄 권한을 골라주세요</p>
            <div className="ob-choices" role="radiogroup">
              {(
                [
                  ["read", "읽기만", "잔고·포지션·체결 기록을 봐요"],
                  ["trade", "주문까지", "말로 주문하고, 매번 승인해요"],
                ] as [Access, string, string][]
              ).map(([a, label, note]) => (
                <button
                  key={a}
                  role="radio"
                  aria-checked={access === a}
                  className={`ob-choice${access === a ? " is-on" : ""}`}
                  onClick={() => setAccess(a)}
                >
                  <span>
                    <b>
                      {label}
                      {a === "read" && <em className="rec">추천</em>}
                    </b>
                    <small>{note}</small>
                  </span>
                  <span className="ob-radio">{access === a && <IconCheck size={14} />}</span>
                </button>
              ))}
              <div className="ob-choice is-locked" aria-disabled="true">
                <span>
                  <b>출금</b>
                  <small>항상 꺼져 있어요</small>
                </span>
                <span className="lock">잠김</span>
              </div>
            </div>
            {venue.connected ? (
              <div className="sheet-actions">
                <button
                  className="btn-ghost danger-text"
                  onClick={() => onDone({ ...venue, connected: undefined }, `${venue.name} 연결을 끊었어요. 저장된 키도 지웠어요.`)}
                >
                  연결 끊기
                </button>
                <button className="btn-dark" onClick={() => onDone({ ...venue, connected: { ...venue.connected!, access } }, "권한을 바꿨어요.")}>
                  저장
                </button>
              </div>
            ) : (
              <button className="btn-dark wide" onClick={() => (isCex ? setStep("key") : finish())}>
                {isCex ? "다음" : `${venue.kind === "wallet" ? venue.name : "지갑"}으로 서명하기`}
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
              <li>{venue.name}에서 API 관리 화면을 열어요</li>
              <li>{access === "read" ? "읽기 권한만" : "읽기와 거래 권한만"} 켜고, 출금은 끈 채로 키를 만들어요</li>
              <li>아래에 붙여넣어요</li>
            </ol>
            <label className="ob-label" htmlFor="api-key">
              API 키
            </label>
            <input id="api-key" className="ob-input" value={key} onChange={(e) => setKey(e.target.value)} placeholder="붙여넣기" autoComplete="off" />
            <label className="ob-label" htmlFor="api-secret">
              시크릿 키
            </label>
            <input
              id="api-secret"
              className="ob-input"
              type="password"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              placeholder="붙여넣기"
              autoComplete="off"
            />
            <label className="check">
              <input type="checkbox" checked={withdraw} onChange={(e) => setWithdraw(e.target.checked)} />
              <span>출금 권한을 끈 키예요</span>
            </label>
            <button className="btn-dark wide" disabled={!key || !secret || !withdraw}>
              연결하기
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
