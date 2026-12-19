import { useEffect, useState } from "react";
import { getLang, t } from "./i18n";
import { IconSpeaker } from "./icons";
import { myVault, walletMessage, type Hex } from "./wallet";
import { call, logout, setSession, useMe, useSession, type Brief, type Me } from "./server";

const errors: Record<string, [string, string]> = {
  invite: ["초대 코드를 확인해 주세요", "Check the invite code"],
  owner: ["이 금고의 소유자 지갑으로 서명해 주세요", "Sign with the wallet that owns this vault"],
  signature: ["서명이 맞지 않아요", "The signature did not match"],
  taken: ["이미 연결된 금고예요", "This vault is already linked"],
  phone: ["+82로 시작하는 번호를 넣어 주세요", "Use the international format, e.g. +8210…"],
  binance: ["읽기 전용 키를 확인해 주세요", "Check the read-only key"],
  code: ["인증번호가 맞지 않거나 시간이 지났어요", "The code is wrong or has expired"],
  rate: ["잠시 뒤에 다시 해 주세요", "Too many tries, please wait a while"],
  join: ["다시 시도해 주세요", "Please try again"],
  locked: ["다시 로그인해 주세요", "Please sign in again"],
};
const say = (e: unknown) => {
  const code = (e as Error)?.message;
  return errors[code] ? t(...errors[code]) : walletMessage(e);
};

/**
 * Sign up on the assistant server (an invite code and the vault owner's signature), or sign in
 * again later with the same wallet. A session lasts 30 days, one device at a time.
 */
export function Join() {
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

/** What is left before the server can watch and act for this user. */
function Setup({ me, reload }: { me: Me; reload: () => void }) {
  const [phone, setPhone] = useState("");
  // Set once a code was texted to the number: it is saved only when the code comes back.
  const [checking, setChecking] = useState(false);
  const [code, setCode] = useState("");
  const [key, setKey] = useState("");
  const [secret, setSecret] = useState("");
  const [link, setLink] = useState<{ agent: boolean; own: boolean; gas: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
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
  const linked = !me.agent || (link?.agent && link.own && link.gas);
  if (!me.missing.length && linked) return null;
  return (
    <section className="section acct">
      <h2 className="section-title">{t("연결", "Connect")}</h2>
      {me.missing.includes("phone") && !checking && (
        <form onSubmit={(e) => (e.preventDefault(), void run(async () => {
          const r = await call<{ verify?: boolean }>("me/phone", { phone: phone.trim() });
          if (r.verify) setChecking(true);
        }))}>
          <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+8210…" inputMode="tel" autoComplete="tel" required />
          <button className="btn is-ghost wide" disabled={busy}>{t("전화번호 저장", "Save phone")}</button>
        </form>
      )}
      {me.missing.includes("phone") && checking && (
        <form onSubmit={(e) => (e.preventDefault(), void run(async () => {
          await call("me/phone/verify", { code: code.trim() });
          setChecking(false);
          setCode("");
        }))}>
          <input value={code} onChange={(e) => setCode(e.target.value)} placeholder={t("문자로 받은 6자리", "6-digit code from the text")} inputMode="numeric" autoComplete="one-time-code" maxLength={6} required />
          <button className="btn is-ghost wide" disabled={busy}>{t("인증", "Verify")}</button>
          <button type="button" className="btn is-ghost wide" disabled={busy} onClick={() => (setChecking(false), setCode(""))}>{t("번호 다시 넣기", "Change number")}</button>
        </form>
      )}
      {me.missing.includes("binance") && (
        <form onSubmit={(e) => (e.preventDefault(), void run(() => call("me/binance", { key: key.trim(), secret: secret.trim() })))}>
          <input value={key} onChange={(e) => setKey(e.target.value)} placeholder={t("바이낸스 읽기 전용 API 키", "Binance read-only API key")} autoComplete="off" required />
          <input value={secret} onChange={(e) => setSecret(e.target.value)} placeholder={t("시크릿", "Secret")} type="password" autoComplete="off" required />
          <button className="btn is-ghost wide" disabled={busy}>{t("키 저장", "Save key")}</button>
        </form>
      )}
      {me.agent && link && !linked && (
        <button className="btn is-yellow wide" disabled={busy} onClick={() => void run(async () => {
          const c = await import("./onchain");
          await c.linkServer(me.vault as Hex, me.agent as Hex);
          setLink(await c.serverLink(me.vault as Hex, me.agent as Hex, me.owner as Hex));
        })}>
          {busy ? t("지갑에서 확인해 주세요", "Confirm in your wallet") : t("금고에 비서 연결", "Link assistant to vault")}
        </button>
      )}
      {error && <p className="acct-error" role="alert">{error}</p>}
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
export function ServerHome() {
  const token = useSession();
  const { me, reload } = useMe();
  const [brief, setBrief] = useState<Brief | null>(null);
  useEffect(() => {
    if (!token) return;
    call<{ briefs: Brief[] }>("brief")
      .then((r) => setBrief(r.briefs[0] ?? null))
      .catch(() => setBrief(null));
  }, [token]);
  if (!token)
    return (
      <section className="section">
        <Join />
      </section>
    );
  return (
    <>
      {me && <Setup me={me} reload={reload} />}
      {brief && <BriefCard brief={brief} />}
      <section className="section">
        <button className="btn is-ghost wide" onClick={() => void logout()}>
          {t("이 기기에서 로그아웃", "Sign out on this device")}
        </button>
      </section>
    </>
  );
}
