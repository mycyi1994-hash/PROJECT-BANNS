import { useEffect, useRef, useState } from "react";
import { getLang, locale, t } from "./i18n";
import { useApp } from "./app-context";
import { Segmented, Toggle } from "./ui";
import { Chart } from "./Chart";
import { useWatch } from "./night/WatchContext";
import { Change } from "./cards";
import { IconCheck, IconRefresh, IconSpeaker } from "./icons";
import { Character } from "./Character";
import { invited } from "./invite";
import { addPasskey, canPasskey, signIn, start } from "./passkey";
import { myVault, walletMessage, type Hex } from "./wallet";
import { call, logout, ServerError, setSession, useMe, useSession, type Brief, type Me } from "./server";

const errors: Record<string, [string, string]> = {
  active: ["감시를 먼저 종료해 주세요", "Stop your watch before changing connections"],
  invite: ["초대 코드가 맞지 않거나 이미 쓰였어요. 받은 코드를 그대로 붙여 넣어 주세요", "The invite code is wrong or already used. Paste it exactly as you got it"],
  owner: ["이 금고의 소유자 지갑이 아니에요. 금고를 만든 지갑으로 바꿔서 다시 해 주세요", "This wallet doesn't own the vault. Switch to the wallet that created it and try again"],
  passkey: ["로그인하지 못했어요. Face ID 로그인을 켠 적이 없다면 초대 링크로 시작해 주세요", "Couldn't sign in. If you never turned on Face ID, start from an invite link"],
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

const walletAccount = new URLSearchParams(location.search).has("wallet");

const failed = (e: unknown) => {
  const name = (e as Error).name;
  return name === "NotAllowedError" || name === "AbortError" ? t("취소됐어요. 다시 눌러 주세요.", "Cancelled. Tap again.") : e instanceof ServerError ? say(e) : t(...errors.passkey);
};

/** An invite and one tap. Face ID is there for people who turned it on, and is never asked for here. */
export function Join() {
  const [invite, setInvite] = useState(invited ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(open: () => Promise<{ token: string }>) {
    setError("");
    setBusy(true);
    try {
      setSession((await open()).token);
    } catch (e) {
      if ((e as Error).message === "invite") setInvite("");
      setError(failed(e));
    } finally { setBusy(false); }
  }
  return <div className="join-panel">
    <Character plain size={96} color="#fcd535" />
    <form className="acct" onSubmit={e => { e.preventDefault(); void run(() => call("guest", { invite: invite.trim(), lang: getLang() })); }}>
      <h2>{t("반갑습니다", "Welcome")}</h2>
      {!(invited && invite) && <input required aria-label={t("초대 코드", "Invite code")} placeholder={t("초대 코드", "Invite code")} autoComplete="off" value={invite} onChange={e => setInvite(e.target.value)} />}
      {error && <p role="alert" className="acct-error">{error}</p>}
      <button className="btn is-yellow wide" disabled={busy}>{t("시작하기", "Get started")}</button>
      {canPasskey() && <button type="button" className="join-switch" disabled={busy} onClick={() => void run(async () => signIn((await start()).challenge))}>{t("Face ID로 로그인", "Sign in with Face ID")}</button>}
    </form>
    {walletAccount && <WalletJoin />}
  </div>;
}

/** Turns on the way back in. Without it, signing out leaves the account for good, so that is asked twice. */
function Access({ me, reload }: { me: Me; reload: () => void }) {
  const app = useApp();
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const back = me.passkey || !!me.vault;
  async function add() {
    setBusy(true);
    try {
      await addPasskey((await start()).challenge);
      reload();
      app.toast(t("이제 Face ID로 로그인할 수 있어요", "You can now sign in with Face ID"));
    } catch (e) {
      app.toast(failed(e));
    } finally { setBusy(false); }
  }
  if (ask) return <div className="forget" role="alertdialog" aria-labelledby="leave-title">
    <b id="leave-title">{t("이 계정으로 다시 들어올 수 없어요", "You won't be able to come back")}</b>
    <p>{t("Face ID 로그인을 켜 두지 않아서, 로그아웃하면 대화와 기록을 다시 볼 수 없어요.", "Face ID sign-in is off, so your conversations and records can't be opened again after signing out.")}</p>
    <div className="forget-row">
      <button className="btn is-ghost" onClick={() => setAsk(false)}>{t("취소", "Cancel")}</button>
      <button className="btn is-danger" onClick={() => void logout()}>{t("로그아웃", "Sign out")}</button>
    </div>
  </div>;
  return <>
    {!back && canPasskey() && <button className="set-row" disabled={busy} onClick={() => void add()}>
      <span className="set-label">{t("Face ID 로그인 켜기", "Turn on Face ID sign-in")}</span>
    </button>}
    <button className="set-row account-end" onClick={() => back ? void logout() : setAsk(true)}>
      <span className="set-label">{t("이 기기에서 로그아웃", "Sign out on this device")}</span>
    </button>
  </>;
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

/** Set by the night watch: the account page then opens on the connection itself. */
export const linking = { open: false };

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
const FRESH = 12 * 3600_000;

/** Banns' note for today. It is written when the page opens, not when someone finds a button for it. */
function Briefing() {
  const app = useApp();
  const [brief, setBrief] = useState<Brief | null>(null);
  const [state, setState] = useState<"busy" | "ready" | "failed">("busy");
  const [reading, setReading] = useState(false);
  const [coin, setCoin] = useState("BTC");
  const asked = useRef(false);
  const latest = async () => (await call<{ briefs: Brief[] }>("brief")).briefs[0] ?? null;
  async function write() {
    setState("busy");
    try {
      await call("brief/now", {});
      setBrief(await latest());
      setState("ready");
    } catch (e) {
      const last = await latest().catch(() => null);
      setBrief(last);
      setState(last ? "ready" : "failed");
      app.toast((e as Error).message === "rate" ? t("새 브리핑은 하루 세 번까지예요", "Three new briefings a day") : t("브리핑을 만들지 못했어요", "Could not write the briefing"));
    }
  }
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    void latest().then((last) => {
      if (!last || Date.now() - last.at > FRESH) return write();
      setBrief(last);
      setState("ready");
    }, () => setState("failed"));
    return () => window.speechSynthesis?.cancel();
  }, []);
  useEffect(() => {
    if (brief && !brief.opened) void call("brief/open", { id: brief.id }).catch(() => undefined);
  }, [brief?.id]);
  function read() {
    if (!brief || !window.speechSynthesis) return;
    speechSynthesis.cancel();
    if (reading) return setReading(false);
    const u = new SpeechSynthesisUtterance(brief.text);
    u.lang = getLang() === "ko" ? "ko-KR" : "en-US";
    u.onend = u.onerror = () => setReading(false);
    setReading(true);
    speechSynthesis.speak(u);
  }
  if (state === "failed") return <button className="btn is-soft wide" onClick={() => void write()}>{t("다시 시도", "Try again")}</button>;
  if (state === "busy" || !brief) return <div className="briefing is-busy" role="status">
    <Character plain size={72} color="#fcd535" />
    <p>{t("오늘 이야기를 정리하고 있어요", "Putting today together")}</p>
  </div>;
  return <div className="briefing">
    <p className="briefing-text">{brief.text}</p>
    <div className="briefing-keys">
      <button className="btn is-yellow" onClick={app.talk}>{t("반스와 얘기하기", "Talk it over")}</button>
      <button className={"round-btn" + (reading ? " is-on" : "")} aria-pressed={reading} aria-label={t("읽어 주기", "Read aloud")} onClick={read}><IconSpeaker size={20} /></button>
      <button className="round-btn" aria-label={t("새로 쓰기", "Write a new one")} onClick={() => void write()}><IconRefresh size={20} /></button>
    </div>
    {!!brief.market?.length && <div className="briefing-market">
      <Segmented label={t("코인", "Coin")} value={coin} onChange={setCoin} options={brief.market.map((m) => [m.symbol, <>{m.symbol} <Change value={m.changePct} /></>])}/>
      <Chart symbol={coin + "USDT"} interval="4h"/>
    </div>}
    <small className="briefing-at">{new Date(brief.at).toLocaleTimeString(locale(), { hour: "numeric", minute: "2-digit" })}{brief.market?.length ? " · Binance" : ""}</small>
  </div>;
}

/** Account and brief, on the Today page when the app runs on an assistant server. */
export function ServerHome({ connection = false }: { connection?: boolean }) {
  const app = useApp();
  const watch = useWatch();
  const token = useSession();
  const { me, reload } = useMe();
  // Talking needs no exchange, so the key is asked for only when someone wants the watch.
  const [connecting, setConnecting] = useState(() => linking.open);
  useEffect(() => { linking.open = false; }, []);
  if (!token)
    return (
      <section className="section">
        <Join />
      </section>
    );
  return (
    <>
      {!connection ? <>
        <Briefing />
        <BriefSettings />
      </> : <section className="section">
        {me && (connecting || !me.missing.includes("binance") ? <Setup me={me} reload={reload} /> : <button className="set-row" onClick={() => setConnecting(true)}>
          <span className="set-label">{t("바이낸스 연결", "Connect Binance")}</span>
          <span className="set-value">{t("선택", "Optional")}</span>
        </button>)}
        {me && !me.missing.length && <div className="card acct">
          <b>{me.vault ? t("테스트넷 금고 계정", "Testnet vault account") : t("반스 계정", "Banns account")}</b>
          {me.phone && <p>{t("인증된 전화", "Verified phone")} · •••• {me.phone}</p>}
          {me.binance && <p>Binance · {t("읽기 전용", "Read only")}</p>}
          <p>{t("기기 푸시", "Device push")} · {watch.view?.config?.push ? t("등록됨", "Registered") : t("미등록", "Off")}</p>
          {watch.view?.config?.vapid && <button className="btn is-soft" onClick={() => void watch.subscribe()}>{t("이 기기에 푸시 연결", "Connect push")}</button>}
          <button className="btn is-yellow" onClick={() => app.go("watch")}>{t("감시 화면으로", "Open watch")}</button>
        </div>}
        {me && <Access me={me} reload={reload} />}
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
      <button className="set-row is-danger" onClick={() => setAsk(true)}>
        <span className="set-label">{t("계정과 데이터 삭제", "Delete my account and data")}</span>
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
  return <div className="brief-daily">
    <div className="set-row">
      <span className="set-label">{t("매일 아침 브리핑", "Daily morning briefing")}{me?.tz && me.tz !== Intl.DateTimeFormat().resolvedOptions().timeZone && <small className="muted"> {me.tz}</small>}</span>
      <input aria-label={t("브리핑 시각", "Briefing time")} type="time" value={at} disabled={busy} onChange={e => setAt(e.target.value)}
        onBlur={() => { if (scheduled && at && at !== scheduled) void save(at); }} />
      {scheduled !== undefined && <Toggle on={!!scheduled} label={t("매일 아침 브리핑", "Daily morning briefing")} onChange={() => { if (!busy && at) void save(scheduled ? null : at); }} />}
    </div>
    {error && <p role="alert">{error}</p>}
  </div>;
}
