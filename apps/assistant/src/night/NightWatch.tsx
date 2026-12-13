import { useEffect, useState } from "react";
import {
  IconAlert,
  IconBell,
  IconCheck,
  IconChevronLeft,
  IconGlobe,
  IconLock,
  IconMoon,
  IconShieldCheck,
  IconSun,
  IconWave,
} from "../icons";
import { getLang, setLang, t, useLang } from "../i18n";
import { isDark, setTheme, useTheme } from "../theme";
import { Call, VoiceInput } from "./Call";
import { History, Insights, Quiz, RatingRow, eventName } from "./Activity";
import { useNight, nano, remote, standalone, type Act } from "./client";
import {
  distance,
  distanceText,
  latest,
  learn,
  pstn,
  simulated,
  type Arm,
  type State,
  type Snapshot,
} from "../../../watch/shared/engine";
import { sample } from "../../../watch/shared/session";
import { kstTime, parseDraft, price } from "../../../watch/shared/voice";
import type { View } from "../../../watch/shared/session";
import "./night.css";

function Sky() {
  return (
    <svg className="nw-sky" aria-hidden viewBox="0 0 460 214" preserveAspectRatio="xMaxYMid slice">
      <defs>
        <radialGradient id="nw-halo">
          <stop stopColor="#f8db84" stopOpacity=".25" />
          <stop offset="1" stopColor="#ceaaf8" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="nw-slope" x2="0.1" y2="1">
          <stop stopColor="#8189ce" stopOpacity=".33" />
          <stop offset="1" stopColor="#323654" stopOpacity=".05" />
        </linearGradient>
      </defs>
      <circle cx="382" cy="76" r="101" fill="url(#nw-halo)" />
      {[
        [213, 34],
        [279, 22],
        [320, 94],
        [443, 66],
        [252, 78],
        [398, 16],
        [333, 41],
        [427, 111],
        [228, 122],
        [290, 115],
        [363, 119],
        [434, 27],
        [306, 50],
      ].map(([x, y], i) => (
        <path
          key={i}
          fill="#f8e9c9"
          opacity={i % 3 === 0 ? 1 : 0.48}
          transform={"translate(" + x + " " + y + ") scale(" + (i % 3 === 0 ? 0.7 : 0.35) + ")"}
          d="M0 -6L1.3 -1.2 6 0 1.3 1.2 0 6 -1.3 1.2 -6 0 -1.3 -1.2Z"
        />
      ))}
      <path transform="translate(-15 23)" fill="#ffdf69" d="M389 39a32 32 0 1 0 25 45 31 31 0 0 1-25-45Z" />
      <path d="M95 177 Q230 145 260 154 T357 140 Q406 108 475 114 L475 221H95Z" fill="url(#nw-slope)" />
      <path d="M0 183Q121 152 226 163T391 158Q438 144 475 139V219H0Z" fill="#171e32" opacity=".8" />
      <path d="M0 189Q185 149 304 189T466 149V219H0Z" fill="#101725" opacity=".65" />
    </svg>
  );
}
const ruleEnd = (s: State) => kstTime(s.rule.until).slice(0, 5);
function Position({ v, stale }: { v: View; stale: boolean }) {
  const s = v.state,
    preview = !s.active && simulated(s.mode);
  const o = preview ? sample(s.now) : !stale && s.health === "ok" && s.active ? s.current : undefined;
  const d = o ? distance(o) : undefined;
  const danger = d !== undefined && d <= s.rule.threshold && s.active;
  const bad = stale || s.health === "degraded" || s.health === "unsupported";
  const health = bad
    ? t("감시 불가", "Unavailable")
    : !s.active
      ? t("대기 중", "Standby")
      : s.health === "closed"
        ? t("포지션 없음", "Flat")
        : s.health === "idle"
          ? t("연결 중", "Connecting")
          : danger
            ? t("기준 도달", "Breach")
            : t("감시 중", "Watching");
  return (
    <section className="nw-position">
      <div className="nw-scenery">
        <Sky />
        <div className="nw-row">
          <span className="nw-coin">
            <i>₿</i>BTCUSDT <small>{o?.side ?? "PERP"}</small>
          </span>
          <span className={"nw-badge " + (danger || bad ? "danger" : s.active ? "ok" : "")}>
            <i />
            {health}
          </span>
        </div>
        <div className="nw-big">{o ? distanceText(o) : "—"}</div>
        <div className="nw-caption">
          {t("예상 청산가까지 거리", "Distance to liquidation")} {preview ? t("· 예시", "· sample") : ""}
        </div>
      </div>
      <div className="nw-values">
        <div>
          <small>{t("표시가격", "Mark price")}</small>
          <b>{o ? price(o.mark) : "—"}</b>
        </div>
        <div>
          <small>{t("예상 청산가", "Est. liquidation")}</small>
          <b>{o ? price(o.liq) : "—"}</b>
        </div>
        <div>
          <small>{t("가격 차이", "Gap")} · USDT</small>
          <b>{o ? price(Math.abs(o.mark - o.liq)) : "—"}</b>
        </div>
      </div>
      <div className="nw-scale" aria-hidden>
        <div style={{ width: s.rule.threshold * 10 + "%" }} />
        <i />
        {d !== undefined && <b style={{ left: Math.min(100, Math.max(0, d * 10)) + "%" }} />}
      </div>
      <div className="nw-legend">
        <span>1% {t("긴급", "urgent")}</span>
        <span>
          {s.rule.threshold}% {t("알림", "alert")}
        </span>
        <span>{!preview && o ? kstTime(o.at) + " KST" : t("격리 · 단방향", "Isolated · one-way")}</span>
      </div>
    </section>
  );
}
function Rules({
  v,
  act,
  busy,
  subscribe,
  inspect,
}: {
  inspect: () => Promise<void>;
  v: View;
  act: Act;
  busy: boolean;
  subscribe: () => Promise<void>;
}) {
  const s = v.state;
  const [threshold, setThreshold] = useState(String(s.rule.threshold)),
    [end, setEnd] = useState(ruleEnd(s));
  const [delay, setDelay] = useState(s.rule.delay),
    [arm, setArm] = useState<Arm>(s.rule.arm);
  const [consent, setConsent] = useState(false),
    [draft, setDraft] = useState(""),
    [hint, setHint] = useState("");
  const tel = pstn(s.mode);
  const [continuous, setContinuous] = useState(false);
  const check = v.config?.checked;
  const ready = simulated(s.mode) || (typeof check === "object" && Math.abs(Date.now() - check.at) < 60000);
  function propose(text: string) {
    setDraft(text);
    const rule = parseDraft(text);
    if (!rule) {
      setHint(t("시간 한 개와 1~3% 기준을 다시 입력해 주세요.", "Specify one KST time and one limit from 1 to 3%."));
      return;
    }
    setContinuous(false);
    setThreshold(String(rule.threshold));
    setEnd(rule.end);
    setHint(t("아래 시간과 기준을 확인한 뒤 시작하세요.", "Review the time and limit below before starting."));
  }
  return (
    <section className="nw-panel">
      <h2>
        <IconMoon size={20} />
        {t("오늘 밤의 규칙", "Tonight’s rule")}
      </h2>
      <p>{t("“아침 7시까지 3% 남으면 깨워줘.”", "“Wake me at 3% until 7 am.”")}</p>
      <form
        className="nw-input"
        onSubmit={(e) => {
          e.preventDefault();
          propose(draft);
        }}
      >
        <VoiceInput receive={propose} />
        <input
          value={draft}
          maxLength={160}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={t("규칙을 말하거나 입력하세요", "Speak or type a rule")}
          aria-label={t("말로 규칙 설정", "Rule in words")}
        />
        <button disabled={!draft.trim()}>{t("미리보기", "Preview")}</button>
      </form>
      {hint && <small role="status">{hint}</small>}
      <div className="nw-form">
        <label>
          {t("종료 시각", "End")} · KST
          <input type="time" disabled={continuous} value={end} onChange={(e) => setEnd(e.target.value)} />
        </label>
        <label>
          {t("알림 기준", "Limit")} · %
          <input
            type="number"
            min={1}
            max={3}
            step="0.1"
            value={threshold}
            onChange={(e) => setThreshold(e.target.value)}
          />
        </label>
      </div>
      {s.mode !== "rehearsal" && (
        <label className="nw-check">
          <input
            type="checkbox"
            checked={continuous}
            onChange={(e) => {
              setConsent(false);
              setContinuous(e.target.checked);
            }}
          />
          {t("직접 끌 때까지 24시간 감시", "Monitor continuously until stopped")}
        </label>
      )}
      <div className="nw-row">
        <b>{t("전화 전 대기", "Delay")}</b>
        <div className="nw-options">
          {([15, 30] as const).map((d) => (
            <button key={d} onClick={() => setDelay(d)} aria-pressed={delay === d}>
              {d}
              {t("초", "s")}
            </button>
          ))}
        </div>
      </div>
      {simulated(s.mode) && (
        <div className="nw-row">
          <b>{t("훈련 방식", "Drill")}</b>
          <select aria-label={t("훈련 방식", "Drill")} value={arm} onChange={(e) => setArm(e.target.value as Arm)}>
            <option value="dialog">{t("대화 전화", "Two-way call")}</option>
            <option value="fixed">{t("고정 안내", "Fixed call")}</option>
            <option value="push">{t("알림만", "Alert only")}</option>
          </select>
        </div>
      )}
      <p className="nw-note">
        {arm === "push"
          ? t("기준에 도달하면 알림만 보내요. 전화하지 않아요.", "Alert only at your limit. No call.")
          : s.mode === "shadow"
            ? t("발신 여부를 기록하고 실제로는 전화하지 않아요.", "Log dial decisions without placing calls.")
            : t(
                (continuous ? "감시 종료 전까지 계속. " : "지금부터 다음 " + end + "까지. ") +
                  threshold +
                  "% 이하이면 알리고 " +
                  delay +
                  "초 뒤 다시 확인해요. 1% 이하는 바로 재확인해요. 한 사건당 한 번만 전화해요.",
                (continuous ? "Until manually stopped. At " : "From now until the next " + end + ". At ") +
                  threshold +
                  "% or less, alert and recheck after " +
                  delay +
                  "s. At 1% recheck immediately. One call per incident.",
              )}
      </p>
      {!simulated(s.mode) && (
        <>
          <button disabled={busy} className="nw-secondary" onClick={() => void inspect()}>
            {t("바이낸스 읽기 전용 연결 검사", "Check Binance read-only access")}
          </button>
          {check && (
            <p role="status">
              {typeof check === "object"
                ? ready
                  ? check.side +
                    " · " +
                    distanceText(check) +
                    " · " +
                    kstTime(check.at) +
                    " KST" +
                    (distance(check) <= Number(threshold)
                      ? t(
                          " · 이미 위험 기준 안이에요. 시작하면 전화가 올 수 있어요.",
                          " · Already inside the limit. A call may follow.",
                        )
                      : "")
                  : t("조회가 만료됐어요.", "Check expired.")
                : check === "closed"
                  ? t("열린 BTCUSDT 포지션이 없어요.", "No open BTCUSDT position.")
                  : check === "unsupported"
                    ? t(
                        "읽기 전용 권한과 격리·단방향 설정을 확인하세요.",
                        "Check read-only permissions, isolated and one-way mode.",
                      )
                    : t("계좌를 확인할 수 없어요.", "Cannot verify account.")}
            </p>
          )}
        </>
      )}
      {v.config?.vapid && (
        <button className="nw-secondary" onClick={() => void subscribe()}>
          <IconBell size={16} />
          {v.config.push ? t("푸시 다시 연결", "Reconnect push") : t("이 기기 푸시 켜기", "Enable push")}
        </button>
      )}
      {tel && (
        <label className="nw-check">
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          <span>
            {t(
              "내 번호 끝자리 " +
                v.config?.phone +
                "로 설정한 시간 동안 자동 전화 수신 및 외부 음성 처리에 동의해요. 감시 종료로 철회할 수 있어요.",
              "I consent to automated calls to my phone ending in " +
                v.config?.phone +
                " and third-party speech processing. Stop the watch to revoke.",
            )}
          </span>
        </label>
      )}
      <button
        className="nw-primary"
        disabled={
          busy ||
          !ready ||
          !end ||
          Number(threshold) < 1 ||
          Number(threshold) > 3 ||
          (tel && !consent) ||
          (s.mode === "live" && !v.config?.push)
        }
        onClick={() =>
          void act({
            type: "arm",
            end,
            continuous,
            threshold: Number(threshold),
            delay,
            arm,
            lang: getLang(),
            consent: !tel || consent,
            origin: nano ? "nano" : "direct",
          })
        }
      >
        <IconShieldCheck size={19} />
        {s.mode === "demo"
          ? t("모의 감시 시작", "Start simulation")
          : s.mode === "shadow"
            ? t("읽기 전용 관찰 시작", "Start shadow watch")
            : s.mode === "rehearsal"
              ? t("실전화 훈련 시작", "Start phone drill")
              : t("실계좌 감시 시작", "Start live watch")}
      </button>
    </section>
  );
}
function Lab({ v, act }: { v: View; act: Act }) {
  const s = v.state;
  const o = typeof v.sample === "object" ? v.sample : undefined;
  const [mark, setMark] = useState(String(o?.mark ?? 100000)),
    [liq, setLiq] = useState(String(o?.liq ?? 94000)),
    [side, setSide] = useState<Snapshot["side"]>(o?.side ?? "LONG");
  useEffect(() => {
    if (o) {
      setMark(String(o.mark));
      setLiq(String(o.liq));
      setSide(o.side);
    }
  }, [o?.mark, o?.liq, o?.side]);
  const set = (
    mark: number,
    liq: number,
    status: "ok" | "unavailable" | "closed" = "ok",
    side: Snapshot["side"] = "LONG",
  ) => void act({ type: "simulate", status, mark, liq, side });
  return (
    <section className="nw-panel">
      <h2>
        <IconWave size={19} />
        {t("가상 계좌 조작", "Replay controls")}
      </h2>
      <p>{t("가격이 그대로여도 계좌가 변하면 어떻게 될까요?", "What changes if only the account moves?")}</p>
      <div className="nw-scenes">
        {(
          [
            [98000, t("위험 진입", "Breach"), "2%"],
            [95500, t("위험 해소", "Recovery"), "4.5%"],
            [99500, t("긴급 진입", "Urgent"), "0.5%"],
          ] as const
        ).map(([l, x, d]) => (
          <button key={l} onClick={() => set(100000, l)} aria-pressed={o?.liq === l && o?.mark === 100000}>
            <strong>{d}</strong>
            {x}
          </button>
        ))}
      </div>
      <div className="nw-options">
        <button onClick={() => set(100000, 94000)}>{t("초기값", "Baseline")}</button>
        <button onClick={() => set(100000, 94000, "unavailable")}>{t("연결 끊김", "Feed lost")}</button>
        <button onClick={() => set(100000, 94000, "closed")}>{t("포지션 종료", "Flat")}</button>
        {s.mode === "demo" && s.active && (
          <button onClick={() => void act({ type: "advance" })}>+15{t("초", "s")}</button>
        )}
      </div>
      <details>
        <summary>{t("직접 가격 입력", "Custom prices")}</summary>
        <div className="nw-form">
          <label>
            {t("표시가격", "Mark")}
            <input type="number" value={mark} onChange={(e) => setMark(e.target.value)} />
          </label>
          <label>
            {t("예상 청산가", "Estimate")}
            <input type="number" value={liq} onChange={(e) => setLiq(e.target.value)} />
          </label>
        </div>
        <div className="nw-row">
          <select value={side} aria-label="Side" onChange={(e) => setSide(e.target.value as Snapshot["side"])}>
            <option>LONG</option>
            <option>SHORT</option>
          </select>
          <button className="nw-text" onClick={() => set(Number(mark), Number(liq), "ok", side)}>
            {t("계좌에 적용", "Apply prices")}
          </button>
        </div>
      </details>
    </section>
  );
}
function Active({ s, act, stale }: { s: State; act: Act; stale: boolean }) {
  const r = latest(s),
    bad = stale || s.health === "degraded" || s.health === "unsupported";
  const due = s.pending !== undefined && r && !r.called && !r.acknowledged && s.rule.arm !== "push";
  const remain = due ? Math.max(0, Math.ceil((s.pending! + s.rule.delay * 1000 - s.now) / 1000)) : 0;
  return (
    <section className={"nw-panel " + (bad ? "nw-bad" : "")}>
      <h2>
        <IconBell size={19} />
        {bad
          ? t("직접 계좌를 확인하세요", "Check your account")
          : due
            ? t("발신 전 재확인", "Rechecking before call")
            : t("감시 중", "Active watch")}
      </h2>
      <p>
        {s.rule.continuous ? "24/7" : ruleEnd(s) + " KST"} · {s.rule.threshold}% · {s.rule.delay}
        {t("초 대기", "s delay")} · v{s.revision}
      </p>
      {bad ? (
        <p>
          {t(
            "최신 값 또는 지원 모드를 확인할 수 없어요. 정확한 수치 안내를 중단했어요.",
            "Fresh data or a supported mode could not be verified. Numbers are withheld.",
          )}
        </p>
      ) : (
        due && <div className="nw-count">{remain}s</div>
      )}
      {s.logs[0] && (
        <p role="status">
          {kstTime(s.logs[0].at)} · {eventName(s.logs[0].kind)}
        </p>
      )}
      {r && !r.acknowledged && (
        <button className="nw-primary" onClick={() => void act({ type: "ack", id: r.id })}>
          <IconCheck size={17} />
          {r.called || r.recovered || s.rule.arm === "push"
            ? t("위험 확인", "Acknowledge")
            : t("확인했어요 · 이번 전화 차단", "Acknowledge · silence this call")}
        </button>
      )}
      {r?.acknowledged && (
        <p>{t("확인 처리했어요. 위험 해소와 별개예요.", "Acknowledged. The risk may still be present.")}</p>
      )}
      {r?.before && simulated(s.mode) && s.current && <Quiz key={r.id} s={s} act={act} r={r} />}
      {r?.finished && <RatingRow r={r} act={act} />}
      <button className="nw-secondary" onClick={() => void act({ type: "stop" })}>
        {t("감시 종료", "Stop watch")}
      </button>
    </section>
  );
}
function Header({ lock }: { lock?: () => void }) {
  useTheme();
  return (
    <header className="nw-row nw-head">
      <a href={standalone ? "#watch" : "?view=overview" + (remote ? "&server=1" : "")}>
        {!standalone && <IconChevronLeft size={16} />}
        <i /> Banns
      </a>
      <div className="nw-row">
        {lock && (
          <button aria-label={t("잠금", "Lock")} onClick={lock}>
            <IconLock size={17} />
          </button>
        )}
        <button aria-label={t("테마 변경", "Change theme")} onClick={() => setTheme(isDark() ? "light" : "dark")}>
          {isDark() ? <IconSun size={18} /> : <IconMoon size={18} />}
        </button>
        <button onClick={() => setLang(getLang() === "ko" ? "en" : "ko")}>
          <IconGlobe size={16} />
          {t("EN", "한국어")}
        </button>
      </div>
    </header>
  );
}
export default function NightWatch() {
  useLang();
  const client = useNight();
  const { view: v, act, locked, stale, error, busy } = client;
  const [tab, setTab] = useState(0),
    [key, setKey] = useState("");
  const s = v?.state;
  const proposal = s && learn(s).suggest;
  useEffect(() => {
    document.title = "Night Watch · Banns";
    document.documentElement.dataset.watch = "on";
    return () => {
      delete document.documentElement.dataset.watch;
    };
  }, []);
  useEffect(() => {
    document.querySelector(".nw")?.scrollTo(0, 0);
  }, [tab, s?.active]);
  return (
    <div className="nw">
      <div className="nw-wrap" id="watch">
        <Header lock={v && s?.mode !== "demo" ? client.lock : undefined} />
        <div className="nw-row nw-title">
          <h1>Night Watch</h1>
          {s && (
            <span className={"nw-tag " + (pstn(s.mode) ? "nw-real" : "")}>
              {s.mode === "demo"
                ? t("시뮬레이션", "Simulation")
                : s.mode === "shadow"
                  ? t("실계좌 · 관찰", "Live · shadow")
                  : s.mode === "rehearsal"
                    ? t("모의 계좌 · 실전화", "Drill · real calls")
                    : t("실계좌 · 실전화", "Live · real calls")}
            </span>
          )}
        </div>
        {stale && (
          <div className="nw-warning" role="alert">
            <IconAlert size={18} />
            {t(
              "서버 연결 끊김 · 마지막 화면의 수치는 사용할 수 없어요.",
              "Disconnected. Do not rely on the last reading.",
            )}
          </div>
        )}
        {error && (
          <button onClick={() => client.setError("")} className="nw-warning" role="alert">
            {error} ×
          </button>
        )}
        {!s || !v ? (
          <section className="nw-panel">
            {locked ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void client.login(key);
                  setKey("");
                }}
              >
                <label>
                  {t("서버 접속 코드", "Server access token")}
                  <input
                    type="password"
                    value={key}
                    autoComplete="off"
                    onChange={(e) => setKey(e.target.value)}
                    required
                  />
                </label>
                <button className="nw-primary">{t("잠금 해제", "Unlock")}</button>
              </form>
            ) : (
              <p>{t("감시 서버에 연결 중…", "Connecting to watch server…")}</p>
            )}
          </section>
        ) : (
          <>
            <p className="nw-sub">
              {s.mode === "demo"
                ? t(
                    "가상 계좌와 모의 통화만 사용해요. 실제로 발신하지 않아요.",
                    "Sample account and simulated calls only. No real calls.",
                  )
                : s.mode === "shadow"
                  ? t("바이낸스 읽기 전용 · 발신 없이 관찰해요.", "Binance read only · outbound calls disabled.")
                  : t(
                      "등록된 휴대폰에 실제로 전화해요. 주문과 출금은 불가능해요.",
                      "Calls your registered phone. No trading or withdrawal access.",
                    )}
            </p>
            {v.config?.callsLeft !== undefined && (
              <p className={v.config.callsLeft === 0 ? "nw-warning" : "nw-sub"}>
                {t(
                  "24시간 발신 잔여 " + v.config.callsLeft + "회 · 통화당 최대 2분",
                  "Remaining calls in 24h · " + v.config.callsLeft + " · Up to 2 minutes each",
                )}
              </p>
            )}
            <nav>
              {[t("감시", "Watch"), t("기록", "History"), t("개인화", "Insights")].map((name, i) => (
                <button key={name} aria-pressed={tab === i} onClick={() => setTab(i)}>
                  {name}
                  {i === 2 && proposal && <i />}
                </button>
              ))}
            </nav>
            {proposal && tab === 0 && (
              <button className="nw-proactive" onClick={() => setTab(2)}>
                {t(
                  "최근 알림을 비교했어요. 30초 대기는 어떨까요?",
                  "I compared recent alerts. Would a 30s delay help?",
                )}{" "}
                →
              </button>
            )}
            {tab === 0 ? (
              <div className="nw-grid">
                <div className="nw-stack">
                  <Position v={v} stale={stale} />
                  {s.mode === "demo" && !s.active && (
                    <button
                      className="nw-try"
                      disabled={busy || stale}
                      onClick={() =>
                        void act({ type: "walkthrough", lang: getLang(), origin: nano ? "nano" : "direct" })
                      }
                    >
                      <IconWave size={22} />
                      <span>
                        <b>{t("모의 전화 바로 체험", "Try a simulated call")}</b>
                        <small>{t("6% → 2% · 15초 대기 건너뛰기", "6% → 2% · skip the 15s wait")}</small>
                      </span>
                      <strong>→</strong>
                    </button>
                  )}
                  {s.active && <Active s={s} act={act} stale={stale} />}
                  {!s.active && s.records[0] && !s.records[0].rating && (
                    <section className="nw-panel">
                      <RatingRow r={s.records[0]} act={act} />
                    </section>
                  )}
                </div>
                <div className="nw-stack">
                  {!s.active && (
                    <Rules
                      key={s.revision}
                      v={v}
                      act={act}
                      busy={busy || stale}
                      subscribe={client.subscribe}
                      inspect={client.inspect}
                    />
                  )}
                  {s.active && simulated(s.mode) && <Lab v={v} act={act} />}
                  {s.active && !simulated(s.mode) && (
                    <section className="nw-panel">
                      <h2>Binance · USDⓈ-M</h2>
                      <p>
                        {t(
                          "BTCUSDT 격리 단방향만 감시합니다. 실제 알림과 거래소 앱을 함께 유지하세요.",
                          "Only isolated one-way BTCUSDT. Keep exchange alerts enabled.",
                        )}
                      </p>
                    </section>
                  )}
                </div>
              </div>
            ) : tab === 1 ? (
              <History s={s} act={act} />
            ) : (
              <Insights s={s} act={act} />
            )}
            <footer>
              <IconLock size={14} />
              {t(
                "읽기 전용 · 청산 방지나 수신을 보장하지 않아요.",
                "Read only · delivery and protection are not guaranteed.",
              )}
            </footer>
            {v.call && <Call key={v.call.id} v={v} act={act} ask={client.ask} error={error} stale={stale} />}
          </>
        )}
      </div>
    </div>
  );
}
