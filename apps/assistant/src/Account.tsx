import { useEffect, useState } from "react";
import { copyText } from "./clipboard";
import { getLang, t } from "./i18n";
import { useApp } from "./app-context";
import { useWatch } from "./night/WatchContext";
import { IconCheck, IconSpeaker } from "./icons";
import { myVault, walletMessage, type Hex } from "./wallet";
import { call, logout, setSession, useMe, useSession, type Brief, type Me } from "./server";

const errors: Record<string, [string, string]> = {
  active: ["감시를 먼저 종료해 주세요", "Stop your watch before changing connections"],
  invite: ["초대 코드가 맞지 않거나 이미 쓰였어요. 받은 코드를 그대로 붙여 넣어 주세요", "The invite code is wrong or already used. Paste it exactly as you got it"],
  owner: ["이 금고의 소유자 지갑이 아니에요. 금고를 만든 지갑으로 바꿔서 다시 해 주세요", "This wallet doesn't own the vault. Switch to the wallet that created it and try again"],
  signature: ["서명이 맞지 않아요. 지갑에서 다시 서명해 주세요", "The signature didn't match. Sign again in your wallet"],
  taken: ["이미 다른 계정에 연결된 금고예요. 가입했다면 아래 '로그인'을 눌러 주세요", "This vault is already linked. If you joined before, use 'Sign in' below"],
  phone: ["국가번호부터 넣어 주세요. 예: +821012345678", "Start with the country code, e.g. +14155550123"],
  binance: ["키를 쓸 수 없어요. 읽기 전용인지, 주문·출금 권한이 꺼져 있는지 확인해 주세요", "We can't use this key. Make sure it's read-only, with trading and withdrawals off"],
  binance_ip: ["이 키에 IP 제한이 없어요. 바이낸스 API 관리에서 '신뢰할 수 있는 IP만 허용'을 켜고 아래 서버 IP를 넣어 주세요", "This key has no IP restriction. In Binance API Management, turn on 'Restrict access to trusted IPs only' and add the server IP below"],
  code: ["인증번호가 틀렸거나 10분이 지났어요. '번호 다시 넣기'로 새 번호를 받아 주세요", "The code is wrong or over 10 minutes old. Use 'Change number' to get a new one"],
  rate: ["시도가 많았어요. 몇 분 뒤에 다시 해 주세요", "Too many tries. Wait a few minutes and try again"],
  join: ["가입을 마치지 못했어요. 잠시 뒤 다시 해 주세요", "Couldn't finish joining. Try again shortly"],
  offline: ["서버에 닿지 못했어요. 인터넷 연결을 확인해 주세요", "Couldn't reach the server. Check your connection"],
  request: ["요청을 처리하지 못했어요. 다시 해 주세요", "That didn't go through. Please try again"],
  locked: ["로그인이 끝났어요. 다시 로그인해 주세요", "Your session ended. Please sign in again"],
};
const say = (e: unknown) => {
  const code = (e as Error)?.message;
  return errors[code] ? t(...errors[code]) : walletMessage(e);
};

/**
 * Signing in rotates the only session. Watch accounts and testnet wallet accounts are separate.
 */
export function Join() {
  const [login, setLogin] = useState(false);
  const [invite, setInvite] = useState("");
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const [reveal, setReveal] = useState(false);
  const [secret, setSecret] = useState("");
  const [key] = useState(() => "bw_" + Array.from(crypto.getRandomValues(new Uint8Array(32)), n => n.toString(16).padStart(2, "0")).join(""));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit() {
    setBusy(true);
    setError("");
    try {
      const result = await call<{ token: string }>(login ? "watch/login" : "watch/join",
        login ? { key: secret.trim() } : { invite: invite.trim(), key, lang: getLang() });
      setSession(result.token);
    } catch (err) {
      setError((err as Error).message === "owner" ? t("로그인 키를 확인해 주세요.", "Check your sign-in key.") : say(err));
    } finally { setBusy(false); }
  }
  return <div className="join-panel">
    <form className="acct" onSubmit={e => { e.preventDefault(); void submit(); }}>
      <h2>{login ? t("다시 로그인", "Sign back in") : t("반스 계정", "Banns account")}</h2>
      {login ? <input required type="password" autoComplete="current-password" placeholder={t("로그인 키", "Sign-in key")} value={secret} onChange={e => setSecret(e.target.value)} /> : <>
        <p>{t("초대 코드로 대화를 시작해요. 거래소 키와 지갑은 필요 없어요.", "Join with an invite. No exchange key or wallet required.")}</p>
        <input required placeholder={t("초대 코드", "Invite code")} autoComplete="off" value={invite} onChange={e => setInvite(e.target.value)} />
        <label>{t("나만의 로그인 키", "Your private sign-in key")}
          <input type={reveal ? "text" : "password"} autoComplete="off" className="login-key" readOnly value={key} onFocus={e => e.target.select()} />
        </label>
        <div className="key-controls">
          <button className="btn is-ghost" type="button" onClick={() => setReveal(!reveal)}>{reveal ? t("숨기기", "Hide") : t("키 보기", "Show key")}</button>
          <button className="btn is-soft" type="button" onClick={async () => {
            const ok = await copyText(key);
            setCopied(ok);
            if (!ok) setError(t("키 보기 후 직접 복사해 주세요.", "Reveal the key to copy it manually."));
          }}>{copied ? t("복사됨", "Copied") : t("키 복사", "Copy key")}</button>
        </div>
        <small>{t("비밀번호 관리자에 보관하세요. 이 키로만 다시 로그인할 수 있고, 분실 시 복구할 수 없어요. 누구에게도 보내지 마세요.", "Save this key in a password manager. It is your only way back in. Keep it secret. Lost keys cannot be recovered.")}</small>
        <label className="saved-key"><input type="checkbox" required checked={saved} onChange={e => setSaved(e.target.checked)} />{t("키를 안전하게 보관했어요", "I stored the key securely")}</label>
      </>}
      {error && <p role="alert" className="acct-error">{error}</p>}
      <button className="btn is-yellow wide" disabled={busy || (!login && !saved)}>{login ? t("로그인", "Sign in") : t("계정 만들기", "Create account")}</button>
      <button type="button" className="btn is-ghost wide" disabled={busy} onClick={() => { setLogin(!login); setError(""); }}>{login ? t("처음 가입하기", "New account") : t("로그인 키가 있어요", "I have a sign-in key")}</button>
    </form>
    <details><summary>{t("선택 · 테스트넷 금고 계정", "Optional · Testnet vault account")}</summary><WalletJoin /></details>
  </div>;
}

function WalletJoin() {
  const [returning, setReturning] = useState(false);
  const [invite, setInvite] = useState("");
  const [vault, setVault] = useState(myVault()?.vault ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function join() {
    setBusy(true);
    setError("");
    try {
      const { signJoin, signLogin } = await import("./onchain");
      const issued = new Date().toISOString();
      const site = location.host;
      if (returning) {
        const signed = await signLogin(vault, issued, site);
        const r = await call<{ token: string }>("login", { ...signed, issued, site });
        setSession(r.token);
        return;
      }
      const signed = await signJoin(vault, invite.trim(), issued, site);
      const r = await call<{ token: string }>("join", {
        invite: invite.trim(),
        owner: signed.owner,
        vault: signed.vault,
        issued,
        site,
        signature: signed.signature,
        lang: getLang(),
        tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
      setSession(r.token);
    } catch (e) {
      setError(say(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      className="acct"
      onSubmit={(e) => {
        e.preventDefault();
        void join();
      }}
    >
      {!returning && (
        <div className="join-need">
          <strong>{t("가입에 필요한 것", "To join you need")}</strong>
          <ul>
            <li>{t("초대 코드", "An invite code")}</li>
            <li>{t("테스트넷 금고 주소", "Your testnet vault address")}</li>
            <li>{t("그 금고를 만든 지갑 (서명만, 돈은 안 나가요)", "The wallet that created it (a signature only, nothing is spent)")}</li>
          </ul>
          <small>{t("가입 후 바로 반스와 대화할 수 있어요.", "You can start a conversation as soon as you join.")}</small>
        </div>
      )}
      {!returning && <input value={invite} onChange={(e) => setInvite(e.target.value)} placeholder={t("초대 코드", "Invite code")} autoComplete="off" required />}
      <input value={vault} onChange={(e) => setVault(e.target.value)} placeholder={t("금고 주소 0x…", "Vault address 0x…")} pattern="0x[0-9a-fA-F]{40}" required />
      {error && <p className="acct-error" role="alert">{error}</p>}
      <button className="btn is-yellow wide" disabled={busy}>
        {busy ? t("서명 기다리는 중…", "Waiting for signature…") : returning ? t("지갑으로 로그인", "Sign in with wallet") : t("지갑으로 가입", "Join with wallet")}
      </button>
      <button type="button" className="btn is-ghost wide" disabled={busy} onClick={() => (setReturning((r) => !r), setError(""))}>
        {returning ? t("처음이에요: 초대 코드로 가입", "New here: join with an invite") : t("이미 가입했어요: 로그인", "Already joined: sign in")}
      </button>
    </form>
  );
}

type Step = { id: string; title: string; why: string; done: boolean };

/** Sign-up first, then each thing the server still needs, in order, one open at a time. */
function steps(me: Me, linked: boolean): Step[] {
  const out: Step[] = [{ id: "join", title: t("가입", "Join"), why: "", done: true }];
  if (me.phone || me.missing.includes("phone")) out.push({
    id: "phone",
    title: t("전화번호 인증", "Verify your phone"),
    why: t("위험할 때 이 번호로 전화해요. 문자로 받은 번호로 확인해요.", "We call this number when it matters. Confirm it with the code we text you."),
    done: !me.missing.includes("phone"),
  });
  if (me.binance || me.missing.includes("binance"))
    out.push({
      id: "binance",
      title: t("바이낸스 읽기 전용 키", "Binance read-only key"),
      why:
        t("포지션을 읽기만 해요. 주문·출금 권한이 있는 키, IP 제한이 없는 키는 거절돼요.", "Used only to read positions. A key that can trade or withdraw, or has no IP restriction, is refused.") +
        (me.serverIp ? t(` 허용할 서버 IP: ${me.serverIp}`, ` Server IP to allow: ${me.serverIp}`) : ""),
      done: !me.missing.includes("binance"),
    });
  if (me.agent)
    out.push({
      id: "link",
      title: t("금고에 비서 연결", "Link the assistant to your vault"),
      why: t("지갑에서 최대 세 번 확인해요: 비서 등록, 내 주소로만 보내기 허용, 수수료용 테스트넷 BNB 조금.", "Up to three wallet confirmations: add the assistant, allow sending to your own address only, a little testnet BNB for fees."),
      done: linked,
    });
  return out;
}

const READY = "banns.setup.ready";

/** What is left before the server can watch and act for this user, as numbered steps. */
function Setup({ me, reload }: { me: Me; reload: () => void }) {
  const app = useApp();
  const watch = useWatch();
  const [phone, setPhone] = useState("");
  // Set once a code was texted to the number: it is saved only when the code comes back.
  const [checking, setChecking] = useState(false);
  const [code, setCode] = useState("");
  const [key, setKey] = useState("");
  const [secret, setSecret] = useState("");
  const [link, setLink] = useState<{ agent: boolean; own: boolean; gas: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [seen, setSeen] = useState(() => localStorage.getItem(READY) === String(me.id));
  useEffect(() => {
    if (!me.agent) return;
    void import("./onchain")
      .then((c) => c.serverLink(me.vault as Hex, me.agent as Hex, me.owner as Hex))
      .then(setLink)
      .catch(() => setLink(null));
  }, [me.vault, me.agent, me.owner]);
  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await fn();
      reload();
    } catch (e) {
      setError(say(e));
    } finally {
      setBusy(false);
    }
  }
  const linked = !me.agent || !!(link?.agent && link.own && link.gas);
  const list = steps(me, linked);
  const current = list.find((s) => !s.done);
  const done = list.filter((s) => s.done).length;
  if (!current) {
    if (seen) return null;
    return (
      <section className="section">
        <div className="card setup-ready">
          <span className="setup-ready-mark" aria-hidden="true"><IconCheck size={18} /></span>
          <div>
            <strong>{t("준비 끝났어요", "You're set up")}</strong>
            <p>{t("감시 화면에서 연락 방식과 권한을 확인하고 직접 켜세요.", "Check the alert mode and permissions, then start your watch.")}</p>
          </div>
          <button className="btn is-yellow wide" onClick={() => {
            localStorage.setItem(READY, String(me.id));
            setSeen(true);
            void watch.refresh();
            app.go("watch");
          }}>{t("밤 감시 켜러 가기", "Set up the night watch")}</button>
        </div>
      </section>
    );
  }
  const form = (id: string) => {
    if (id === "phone" && !checking)
      return (
        <form onSubmit={(e) => (e.preventDefault(), void run(async () => {
          const r = await call<{ verify?: boolean }>("me/phone", { phone: phone.trim() });
          if (r.verify) setChecking(true);
        }))}>
          <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+8210…" inputMode="tel" autoComplete="tel" aria-label={t("전화번호", "Phone number")} required />
          <button className="btn is-yellow wide" disabled={busy}>{busy ? t("보내는 중…", "Sending…") : t("인증번호 받기", "Text me a code")}</button>
        </form>
      );
    if (id === "phone")
      return (
        <form onSubmit={(e) => (e.preventDefault(), void run(async () => {
          await call("me/phone/verify", { code: code.trim() });
          setChecking(false);
          setCode("");
        }))}>
          <p className="setup-note">{t(`${phone.trim()}로 6자리를 보냈어요. 10분 안에 넣어 주세요.`, `We texted a 6-digit code to ${phone.trim()}. It lasts 10 minutes.`)}</p>
          <input value={code} onChange={(e) => setCode(e.target.value)} placeholder={t("문자로 받은 6자리", "6-digit code from the text")} inputMode="numeric" autoComplete="one-time-code" maxLength={6} aria-label={t("인증번호", "Code")} required />
          <button className="btn is-yellow wide" disabled={busy}>{t("인증", "Verify")}</button>
          <button type="button" className="btn is-ghost wide" disabled={busy} onClick={() => (setChecking(false), setCode(""), setError(""))}>{t("번호 다시 넣기", "Change number")}</button>
        </form>
      );
    if (id === "binance")
      return (
        <form onSubmit={(e) => (e.preventDefault(), void run(() => call("me/binance", { key: key.trim(), secret: secret.trim() })))}>
          <input value={key} onChange={(e) => setKey(e.target.value)} placeholder={t("API 키", "API key")} aria-label={t("바이낸스 API 키", "Binance API key")} autoComplete="off" required />
          <input value={secret} onChange={(e) => setSecret(e.target.value)} placeholder={t("시크릿", "Secret")} aria-label={t("바이낸스 시크릿", "Binance secret")} type="password" autoComplete="off" required />
          <button className="btn is-yellow wide" disabled={busy}>{busy ? t("권한 확인 중…", "Checking permissions…") : t("키 확인하고 저장", "Check and save key")}</button>
        </form>
      );
    if (id === "link")
      return link ? (
        <button className="btn is-yellow wide" disabled={busy} onClick={() => void run(async () => {
          const c = await import("./onchain");
          await c.linkServer(me.vault as Hex, me.agent as Hex);
          setLink(await c.serverLink(me.vault as Hex, me.agent as Hex, me.owner as Hex));
        })}>
          {busy ? t("지갑에서 확인해 주세요", "Confirm in your wallet") : t("지갑으로 연결", "Link with wallet")}
        </button>
      ) : (
        <p className="setup-note">{t("금고 상태를 읽는 중이에요…", "Reading your vault…")}</p>
      );
    return null;
  };
  return (
    <section className="section acct">
      <div className="setup-head">
        <h2 className="section-title">{t("시작하기", "Get started")}</h2>
        <span className="setup-count">{done}/{list.length + 1}</span>
      </div>
      <div className="setup-bar" aria-hidden="true"><span style={{ width: `${(done / (list.length + 1)) * 100}%` }} /></div>
      <ol className="setup">
        {[...list, { id: "watch", title: t("첫 밤 감시 켜기", "Turn on your first night watch"), why: "", done: false }].map((s, i) => {
          const state = s.done ? "done" : s === current ? "now" : "next";
          return (
            <li key={s.id} className={`setup-step is-${state}`} aria-current={state === "now" ? "step" : undefined}>
              <span className="setup-num" aria-hidden="true">{s.done ? <IconCheck size={14} /> : i + 1}</span>
              <div className="setup-body">
                <span className="setup-title">
                  {s.title}
                  <span className="sr-only">{state === "done" ? t(" · 완료", " · done") : state === "now" ? t(" · 지금 할 일", " · now") : t(" · 대기", " · waiting")}</span>
                </span>
                {state === "now" && (
                  <>
                    <p className="setup-why">{s.why}</p>
                    {form(s.id)}
                    {error && <p className="acct-error" role="alert">{error}</p>}
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** The latest morning brief. Seen once = opened, for the pilot's read rate. */
function BriefCard({ brief }: { brief: Brief }) {
  useEffect(() => {
    if (!brief.opened) void call("brief/open", { id: brief.id }).catch(() => undefined);
  }, [brief.id, brief.opened]);
  const when = new Date(brief.at).toLocaleTimeString(getLang() === "ko" ? "ko-KR" : "en-US", { hour: "2-digit", minute: "2-digit" });
  return (
    <section className="section">
      <div className="card brief">
        <div className="card-head">
          <span>{t("아침 브리핑", "Morning brief")}</span>
          <button className="icon-btn" aria-label={t("읽어 주기", "Read aloud")} onClick={() => {
            if (!("speechSynthesis" in window)) return;
            const u = new SpeechSynthesisUtterance(brief.text);
            u.lang = getLang() === "ko" ? "ko-KR" : "en-US";
            speechSynthesis.cancel();
            speechSynthesis.speak(u);
          }}>
            <IconSpeaker size={18} />
          </button>
        </div>
        <p>{brief.text}</p>
        <small className="card-note">{when}</small>
      </div>
    </section>
  );
}

/** Account and brief, on the Today page when the app runs on an assistant server. */
export function ServerHome({ connection = false }: { connection?: boolean }) {
  const app = useApp();
  const watch = useWatch();
  const token = useSession();
  const { me, reload } = useMe();
  const [brief, setBrief] = useState<Brief | null>(null);
  const [generating, generate] = useState(false);
  async function requestBrief() {
    generate(true);
    try {
      await call("brief/now", {});
      const history = await call<{briefs: Brief[]}>("brief");
      setBrief(history.briefs[0] ?? null);
    } catch (err) {
      app.toast((err as Error).message === "rate" ? t("직접 요청은 하루 3회까지예요.", "Three requests allowed per day.")
        : t("브리핑을 만들지 못했어요.", "Could not create the brief."));
    } finally { generate(false); }
  }
  useEffect(() => {
    if (!token || connection) return;
    call<{ briefs: Brief[] }>("brief")
      .then((r) => setBrief(r.briefs[0] ?? null))
      .catch(() => setBrief(null));
  }, [token, connection]);
  if (!token)
    return (
      <section className="section">
        <Join />
      </section>
    );
  return (
    <>
      {!connection ? <>
        {brief ? <BriefCard brief={brief} /> : <p>{t("아직 받은 브리핑이 없어요.", "No briefs yet.")}</p>}
        <button className="btn wide is-yellow" onClick={requestBrief} disabled={generating}>{generating ? "…" : t("지금 브리핑 받기", "Get a briefing now")}</button>
        <button className="btn wide is-ghost" onClick={() => app.go("records")}>{t("내 기록에서 복기하기", "Review in Records")}</button>
        <BriefSettings />
        <button className="btn wide is-ghost" onClick={() => app.go("connect")}>{t("계정 및 연결 관리", "Manage connections")}</button>
      </> : <section className="section">
        <h2>{t("계정 및 연결", "Account & connections")}</h2>
        {me && <Setup me={me} reload={reload} />}
        {me && !me.missing.length && <div className="card acct">
          <b>{me.vault ? t("테스트넷 금고 계정", "Testnet vault account") : t("반스 계정", "Banns account")}</b>
          {me.phone && <p>{t("인증된 전화", "Verified phone")} · •••• {me.phone}</p>}
          {me.binance && <p>Binance · {t("읽기 전용", "Read only")}</p>}
          <p>{t("기기 푸시", "Device push")} · {watch.view?.config?.push ? t("등록됨", "Registered") : t("미등록", "Off")}</p>
          {watch.view?.config?.vapid && <button className="btn is-soft" onClick={() => void watch.subscribe()}>{t("이 기기에 푸시 연결", "Connect push")}</button>}
          <button className="btn is-yellow" onClick={() => app.go("watch")}>{t("감시 화면으로", "Open watch")}</button>
        </div>}
        <button className="btn is-ghost wide" onClick={() => void logout()}>
          {t("이 기기에서 로그아웃", "Sign out on this device")}
        </button>
        <Forget />
      </section>}
    </>
  );
}

/**
 * Deletes the account: number, key, conversation, memories, briefs and call history, and the same rows
 * in every backup. Two steps, because it cannot be undone. The vault on testnet is not the server's to delete.
 */
function Forget() {
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!ask)
    return (
      <button className="btn is-ghost wide forget-open" onClick={() => setAsk(true)}>
        {t("계정과 데이터 삭제", "Delete my account and data")}
      </button>
    );
  return (
    <div className="forget" role="alertdialog" aria-labelledby="forget-title">
      <b id="forget-title">{t("정말 삭제할까요?", "Delete everything?")}</b>
      <p>
        {t(
          "전화번호, 바이낸스 키, 대화, 기억, 브리핑, 통화 기록이 지워지고 백업에서도 지워집니다. 되돌릴 수 없어요. 야간 감시도 멈춥니다. 테스트넷 금고는 체인 위에 그대로 남습니다.",
          "Your phone number, Binance key, conversations, memories, briefs and call history are deleted, from the backups too. This cannot be undone, and the night watch stops. The testnet vault stays on chain.",
        )}
      </p>
      {error && <p className="forget-error">{error}</p>}
      <div className="forget-row">
        <button className="btn is-ghost" disabled={busy} onClick={() => setAsk(false)}>
          {t("취소", "Cancel")}
        </button>
        <button
          className="btn is-danger"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            setError("");
            call("me/forget", {})
              .then(() => setSession(null))
              .catch(() => setError(t("지금은 삭제하지 못했어요. 잠시 뒤 다시 해 주세요.", "Could not delete right now. Try again in a moment.")))
              .finally(() => setBusy(false));
          }}
        >
          {busy ? t("삭제 중…", "Deleting…") : t("영구 삭제", "Delete permanently")}
        </button>
      </div>
    </div>
  );
}

export function BriefSettings() {
  const { me } = useMe();
  const [scheduled, setScheduled] = useState<string | null>();
  const [at, setAt] = useState("07:30");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    call<{ tasks: { kind: string; args: string }[] }>("brief").then(r => {
      const task = r.tasks.find(t => t.kind === "morning_brief");
      const value = task ? JSON.parse(task.args).at : null;
      setScheduled(value);
      if (value) setAt(value);
    }).catch(() => setError(t("예약을 읽지 못했어요.", "Could not load schedule.")));
  }, []);
  async function save(value: string | null) {
    setBusy(true);
    setError("");
    try { await call("me/briefing", { at: value }); setScheduled(value); }
    catch { setError(t("저장하지 못했어요.", "Could not save schedule.")); }
    finally { setBusy(false); }
  }
  return <section className="card acct">
    <strong>{t("아침 브리핑", "Morning briefing")} · {me?.tz}</strong>
    <p role="status">{scheduled === undefined ? "…" : scheduled ? scheduled + t(" 매일", " daily") : t("예약 꺼짐", "Off")}</p>
    <input aria-label={t("브리핑 시각", "Briefing time")} type="time" value={at} onChange={e => setAt(e.target.value)} />
    <button className="btn is-soft" disabled={busy || scheduled === undefined || scheduled === at || !at} onClick={() => void save(at)}>{t("매일 이 시간에 받기", "Schedule daily")}</button>
    {scheduled && <button className="btn is-ghost" disabled={busy} onClick={() => void save(null)}>{t("예약 끄기", "Turn off")}</button>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
