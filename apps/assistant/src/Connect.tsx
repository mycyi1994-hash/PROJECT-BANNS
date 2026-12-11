import { useEffect, useState } from "react";
import { IconCheck, IconChevronLeft, IconShield, IconX } from "./icons";

type Kind = "cex" | "wallet" | "dex";
type Access = "read" | "trade";

export type Venue = {
  id: string;
  name: string;
  kind: Kind;
  note: string;
  mark: string;
  tint: string;
  connected?: { access: Access; detail: string; synced: string };
};

export const seedVenues: Venue[] = [
  {
    id: "binance",
    name: "Binance",
    kind: "cex",
    note: "현물 · 선물",
    mark: "B",
    tint: "#fcd535",
    connected: { access: "read", detail: "잔고 · 포지션 · 체결 90일", synced: "2분 전" },
  },
  { id: "bybit", name: "Bybit", kind: "cex", note: "현물 · 선물", mark: "By", tint: "#ffe9b0" },
  { id: "okx", name: "OKX", kind: "cex", note: "현물 · 선물", mark: "O", tint: "#e9eaec" },
  { id: "upbit", name: "업비트", kind: "cex", note: "원화 현물", mark: "U", tint: "#dbe7ff" },
  { id: "bithumb", name: "빗썸", kind: "cex", note: "원화 현물", mark: "빗", tint: "#ffe2cf" },
  {
    id: "wallet",
    name: "내 지갑",
    kind: "wallet",
    note: "MetaMask · Trust Wallet · WalletConnect",
    mark: "W",
    tint: "#e9eaec",
    connected: { access: "trade", detail: "0x3f…9a2c · BNB Chain", synced: "방금" },
  },
  { id: "pancake", name: "PancakeSwap", kind: "dex", note: "BNB Chain 스왑", mark: "P", tint: "#e8f3ef" },
  { id: "aster", name: "Aster", kind: "dex", note: "BNB Chain 선물", mark: "A", tint: "#f1ebff" },
  { id: "hyperliquid", name: "Hyperliquid", kind: "dex", note: "선물", mark: "H", tint: "#e3f7f3" },
];

type Props = {
  venues: Venue[];
  onChange: (v: Venue[]) => void;
  onToast: (t: string) => void;
};

export function ConnectPage({ venues, onChange, onToast }: Props) {
  const [open, setOpen] = useState<Venue | null>(null);
  const count = venues.filter((v) => v.connected).length;

  const groups: [Kind, string, string][] = [
    ["cex", "거래소", "API 키로 연결해요. 출금 권한이 있는 키는 받지 않아요."],
    ["wallet", "지갑", "서명 한 번으로 연결해요. 개인 키는 기기 밖으로 나가지 않아요."],
    ["dex", "탈중앙 거래소", "연결한 지갑으로 거래해요. 주문은 Banns 금고의 규칙을 거쳐요."],
  ];

  return (
    <div className="page">
      <div className="page-head">
        <h1>연결</h1>
        <p className="muted">연결하면 내 포지션과 매매 습관을 보고 먼저 알려드려요.</p>
      </div>

      <section className="vault">
        <div className="vault-top">
          <span className="vault-mark" aria-hidden="true" />
          <div>
            <b>Banns 금고</b>
            <small>BNB Chain · 내 규칙을 체인이 지켜요</small>
          </div>
          <span className="pill pill-approved">켜짐</span>
        </div>
        <div className="vault-stats">
          <div>
            <b>{count}</b>
            <span>연결됨</span>
          </div>
          <div>
            <b>500</b>
            <span>하루 한도 USDC</span>
          </div>
          <div>
            <b>2</b>
            <span>걸린 규칙</span>
          </div>
        </div>
      </section>

      <ul className="promises">
        <li>
          <IconShield size={17} /> 출금 권한은 어떤 경우에도 받지 않아요
        </li>
        <li>
          <IconCheck size={17} /> 주문은 매번 승인을 받고, 한도와 규칙을 넘으면 금고가 막아요
        </li>
      </ul>

      {groups.map(([kind, label, sub]) => (
        <section key={kind} className="venue-group">
          <div className="venue-head">
            <h2>{label}</h2>
            <p>{sub}</p>
          </div>
          <ul className="venues">
            {venues
              .filter((v) => v.kind === kind)
              .map((v) => (
                <li key={v.id}>
                  <button className="venue" onClick={() => setOpen(v)}>
                    <span className="venue-mark" style={{ background: v.tint }}>
                      {v.mark}
                    </span>
                    <span className="venue-text">
                      <b>{v.name}</b>
                      <small>{v.connected ? `${v.connected.detail} · ${v.connected.synced}` : v.note}</small>
                    </span>
                    {v.connected ? (
                      <span className={`access access-${v.connected.access}`}>
                        {v.connected.access === "read" ? "읽기 전용" : "주문 가능"}
                      </span>
                    ) : (
                      <span className="connect-btn">연결</span>
                    )}
                  </button>
                </li>
              ))}
          </ul>
        </section>
      ))}

      <p className="fine">연결 정보는 이 기기에 암호화해서 보관해요. 데모라 실제 계정에는 연결되지 않아요.</p>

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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const finish = () => {
    setStep("checking");
    window.setTimeout(() => {
      onDone(
        {
          ...venue,
          connected: {
            access,
            detail: isCex ? (venue.note.includes("선물") ? "잔고 · 포지션 · 체결 90일" : "잔고 · 체결 90일") : "0x3f…9a2c · BNB Chain",
            synced: "방금",
          },
        },
        `${venue.name}을 연결했어요. 매매 기록을 불러오는 중이에요.`,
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
            <span className="venue-mark" style={{ background: venue.tint }}>
              {venue.mark}
            </span>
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
            <small>{isCex ? "출금 권한이 꺼져 있는지 먼저 확인해요" : "BNB Chain 금고와 연결하고 있어요"}</small>
          </div>
        )}

        {step === "access" && (
          <>
            <p className="sheet-sub">Banns가 이 계정에서 무엇을 할 수 있을지 골라주세요.</p>
            <div className="ob-choices" role="radiogroup">
              {(
                [
                  ["read", "읽기만", "잔고, 포지션, 체결 기록만 봐요. 브리핑과 습관 분석에 써요."],
                  ["trade", "주문까지", "말로 주문할 수 있어요. 매번 승인을 받고, 규칙을 넘으면 막혀요."],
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
                  <small>항상 막혀 있어요. 해킹당해도 돈이 밖으로 나가지 않게요.</small>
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
                {isCex ? "다음" : "지갑으로 서명하기"}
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
              <span>출금 권한을 끈 키예요. 켜져 있으면 연결이 거절돼요.</span>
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
