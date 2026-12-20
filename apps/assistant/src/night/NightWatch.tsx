import { useEffect, useState } from "react";
import {
  IconAlert,
  IconBell,
  IconCheck,
  IconChevronRight,
  IconGlobe,
  IconList,
  IconLock,
  IconMoon,
  IconMore,
  IconShieldCheck,
  IconWave,
  IconBulb,
} from "../icons";
import { getLang, setLang, t } from "../i18n";
import { isDark, setTheme, useTheme } from "../theme";
import { useApp } from "../app-context";
import { Join } from "../Account";
import { Character } from "../Character";
import { modeName } from "../NightLink";
import { Sheet, SheetHead, TokenIcon, Toggle } from "../ui";
import { RiskTrace } from "./RiskTrace";
import { VoiceInput } from "./Call";
import { TALK_FIRST } from "../Home";
import { CallSummary, History, Insights, Quiz, RatingRow, eventName } from "./Activity";
import { multiUser, nano, type Act } from "./client";
import { useWatch, type WatchDraft } from "./WatchContext";
import {
  callStatus,
  distance,
  distanceText,
  latest,
  learn,
  pstn,
  simulated,
  type Arm,
  type State,
  type Snapshot,
} from "@banns/watch/engine";
import { kstTime, parseDraft, price } from "@banns/watch/voice";
import { DEMO_MARK, demoLiq, type View } from "@banns/watch/session";
import "./night.css";

const ruleEnd = (s: State) => kstTime(s.rule.until).slice(0, 5);

export function WatchTools() {
  const [open, setOpen] = useState(false);
  const { view, lock } = useWatch();
  useTheme();
  const close = () => setOpen(false);
  const title = t("감시 설정", "Watch settings");
  return (
    <>
      <button className="round-btn" aria-label={title} onClick={() => setOpen(true)}>
        <IconMore />
      </button>
      {open && (
        <Sheet label={title} onClose={close}>
          <SheetHead title={title} onClose={close} />
          <button className="nw-item" onClick={() => setLang(getLang() === "ko" ? "en" : "ko")}>
            <IconGlobe size={19} />
            {t("언어", "Language")}
            <span>{t("English", "한국어")}</span>
          </button>
          <div className="nw-item">
            <IconMoon size={19} />
            {t("다크 모드", "Dark mode")}
            <span />
            <Toggle
              label={t("테마 변경", "Change theme")}
              on={isDark()}
              onChange={() => setTheme(isDark() ? "light" : "dark")}
            />
          </div>
          {view && view.state.mode !== "demo" && (
            <button
              className="nw-item"
              onClick={() => {
                lock();
                close();
              }}
            >
              <IconLock size={18} />
              {multiUser ? t("로그아웃", "Sign out") : t("감시 화면 잠금", "Lock watch")}
            </button>
          )}
          <p className="fine">
            {t(
              "계좌를 조회하고 알려드려요. 주문과 출금은 할 수 없어요.",
              "I can read your position and alert you. I can’t trade or withdraw.",
            )}
          </p>
        </Sheet>
      )}
    </>
  );
}

function Position({ v, stale }: { v: View; stale: boolean }) {
  const s = v.state;
  const o = !stale && s.health === "ok" && s.active ? s.current : undefined;
  const incident = latest(s);
  const danger = o && distance(o) <= s.rule.threshold;
  const bad = stale || s.health === "degraded" || s.health === "unsupported";
  const health = bad
    ? t("확인 불가", "Unavailable")
    : s.health === "closed"
      ? t("포지션 없음", "Flat")
      : !o
        ? t("연결 중", "Connecting")
        : danger
          ? t("기준 도달", "Breach")
          : t("감시 중", "Watching");
  return (
    <section className="card nw-position">
      <div className="card-head">
        <span className="nw-coin">
          <TokenIcon token="BTC" size={27} />
          BTCUSDT {o && <small>{o.side === "LONG" ? t("롱", "Long") : t("숏", "Short")}</small>}
        </span>
        <span className={"status " + (bad || danger ? "is-down" : o ? "is-up" : "is-warn")}>
          <i />
          {health}
        </span>
      </div>
      {bad && <p role="alert">{t("마지막 감시 처리", "Last watch update")} · {kstTime(s.now)} KST · {t("거래소에서 확인하세요", "Check the exchange")}</p>}
      <div className="nw-figure">
        <div>
          <small>{t("예상 청산가까지 거리", "Gap to liquidation")}</small>
          <div className={"nw-big" + (danger ? " down" : "")}>{o ? distanceText(o) : "—"}</div>
        </div>
        <Character color="#fcd535" size={84} />
      </div>
      {o && incident && (s.mode !== "rehearsal" || incident.score) && <RiskTrace r={incident} current={o} />}
      <div className="nw-values">
        <div>
          <small>{t("표시가격", "Mark")}</small>
          <b>{o ? price(o.mark) : "—"}</b>
        </div>
        <div>
          <small>{t("예상 청산가", "Est. liquidation")}</small>
          <b>{o ? price(o.liq) : "—"}</b>
        </div>
        <div>
          <small>{t("차이", "Gap")} · USDT</small>
          <b>{o ? price(Math.abs(o.mark - o.liq)) : "—"}</b>
        </div>
      </div>
      {o && (
        <div className="nw-stamp">
          {kstTime(o.at)} KST · {simulated(s.mode) ? t("가상 계좌", "Sample account") : "Binance USDⓈ-M"}
        </div>
      )}
    </section>
  );
}

function RuleEditor({
  initial,
  mode,
  onSave,
  close,
}: {
  initial: Required<WatchDraft>;
  mode: State["mode"];
  onSave: (value: Required<WatchDraft>) => void;
  close: () => void;
}) {
  const [threshold, setThreshold] = useState(String(initial.threshold));
  const [end, setEnd] = useState(initial.end);
  const [continuous, setContinuous] = useState(initial.continuous);
  const [delay, setDelay] = useState(initial.delay);
  const [arm, setArm] = useState<Arm>(initial.arm);
  const [draft, setDraft] = useState("");
  const [hint, setHint] = useState("");
  const [pending, setPending] = useState(false);
  const title = t("감시 규칙", "Watch rule");
  const valid = Number(threshold) >= 1 && Number(threshold) <= 3 && !!end;
  // A sentence fills the fields below; one it cannot read never locks saving, the fields stay as they are.
  function propose(text: string) {
    setDraft(text);
    setPending(false);
    const rule = parseDraft(text);
    if (!rule) {
      setHint(
        t(
          `지금은 '청산가까지 몇 % 남으면' 규칙만 돼요(예: 아침 7시까지 3% 남으면 깨워줘). 문장에서 시각과 %를 찾지 못해서 아래 값(${continuous ? "직접 끌 때까지" : end} · ${threshold}%)으로 저장돼요. 바꾸려면 숫자를 고치세요.`,
          `Only "within N% of liquidation" rules work for now (e.g. wake me at 3% until 7 am). I couldn't find a time and a percent in that, so the values below (${continuous ? "until stopped" : end} · ${threshold}%) will be saved; edit them to change.`,
        ),
      );
      return undefined;
    }
    setContinuous(false);
    setThreshold(String(rule.threshold));
    setEnd(rule.end);
    setHint(t("문장대로 아래 시각과 기준을 채웠어요.", "Filled in the time and limit from your words."));
    return rule;
  }
  return (
    <Sheet label={title} onClose={close} tall>
      <SheetHead title={title} onClose={close} lead={<IconMoon size={18} />} />
      <div className="nw nw-editor">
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
            aria-label={t("말로 규칙 설정", "Rule in words")}
            placeholder={t("말하거나 입력하세요", "Speak or type a rule")}
            value={draft}
            maxLength={160}
            onChange={(e) => {
              setDraft(e.target.value);
              setHint("");
              setPending(!!e.target.value.trim());
            }}
          />
          <button disabled={!draft.trim()}>{t("미리보기", "Preview")}</button>
        </form>
        {hint && <small role="status">{hint}</small>}
        <div className="nw-form">
          <label>
            {t("종료 시각", "End")} · KST
            <input type="time" value={end} disabled={continuous} onChange={(e) => setEnd(e.target.value)} />
          </label>
          <label>
            {t("알림 기준", "Limit")} · %
            <input
              type="number"
              inputMode="decimal"
              min={1}
              max={3}
              step="any"
              value={threshold}
              onChange={(e) => setThreshold(e.target.value)}
            />
          </label>
        </div>
        {mode !== "rehearsal" && (
          <div className="nw-row">
            <b>{t("직접 끌 때까지 감시", "Watch until I stop")}</b>
            <Toggle
              on={continuous}
              label={t("직접 끌 때까지 24시간 감시", "Monitor continuously until stopped")}
              onChange={() => {
                setContinuous(!continuous);
                if (!end) setEnd("07:00");
              }}
            />
          </div>
        )}
        {simulated(mode) && (
          <div className="nw-row">
            <b>{t("훈련 방식", "Drill")}</b>
            <select aria-label={t("훈련 방식", "Drill")} value={arm} onChange={(e) => setArm(e.target.value as Arm)}>
              <option value="dialog">{t("대화 전화", "Two-way call")}</option>
              <option value="fixed">{t("고정 안내", "Fixed call")}</option>
              <option value="push">{t("알림만", "Alert only")}</option>
            </select>
          </div>
        )}
        {arm !== "push" && (
          <div className="nw-row">
            <b>{t("전화 전 대기", "Call delay")}</b>
            <div className="nw-options">
              {([15, 30] as const).map((d) => (
                <button key={d} onClick={() => setDelay(d)} aria-pressed={delay === d}>
                  {d}
                  {t("초", "s")}
                </button>
              ))}
            </div>
          </div>
        )}
        <p className="fine">
          {!valid
            ? t("종료 시각과 1~3% 사이의 기준을 확인해 주세요.", "Check the time and the 1–3% limit.")
            : pending
              ? t("저장하면 입력한 문장을 먼저 반영해요.", "Saving applies your sentence first.")
              : t("규칙을 저장한 뒤 감시 화면에서 시작해 주세요.", "Review the rule, then start on the watch screen.")}
        </p>
      </div>
      <button
        className="btn wide is-yellow"
        disabled={!valid}
        onClick={() => {
          // A typed sentence not yet previewed is applied first; if it reads, its values are saved.
          const rule = pending ? propose(draft) : undefined;
          if (pending && !rule) return;
          onSave(
            rule
              ? { end: rule.end, continuous: false, threshold: rule.threshold, arm, delay }
              : { end, continuous, threshold: Number(threshold), arm, delay },
          );
        }}
      >
        {t("규칙 저장", "Save rule")}
      </button>
    </Sheet>
  );
}

function Rules({ v }: { v: View }) {
  const { act, inspect, subscribe, busy: working, stale, draft, setDraft } = useWatch();
  const { toast } = useApp();
  const [editing, setEditing] = useState(false);
  const [consent, setConsent] = useState(false);
  // Banns is a second alarm: the owner says their own exchange alerts and phone alarm are on.
  const [backup, setBackup] = useState(false);
  const busy = working || stale;
  const s = v.state;
  const tel = pstn(s.mode);
  const check = v.config?.checked;
  const ready = simulated(s.mode) || (typeof check === "object" && Math.abs(Date.now() - check.at) < 60000);
  // A real watch needs a fresh account check (one minute). Run it on arrival and keep it fresh.
  useEffect(() => {
    if (simulated(s.mode)) return;
    if (!ready) void inspect();
    const id = window.setInterval(() => void inspect(), 50000);
    return () => window.clearInterval(id);
  }, [s.mode]);
  const end = draft?.end ?? ruleEnd(s),
    continuous = draft?.continuous ?? false,
    threshold = draft?.threshold ?? s.rule.threshold,
    delay = draft?.delay ?? s.rule.delay,
    arm = draft?.arm ?? s.rule.arm;
  const rule = { end, continuous, threshold, delay, arm };
  const until = continuous ? t("직접 끌 때까지", "Until stopped") : end + " KST";
  const description =
    arm === "push"
      ? t("알림만", "Alert only")
      : s.mode === "shadow"
        ? t("관찰만", "Observe only")
        : delay +
          t("초 후 ", "s · ") +
          (arm === "fixed" ? t("고정 안내", "Fixed call") : t("대화 전화", "Two-way call"));
  return (
    <section className="nw-setup">
      <div className="rule-title"><h2>{t("내 감시 규칙", "My watch rule")}</h2><span>{t("감시 꺼짐", "Watch off")}</span></div>
      <button
        className="card nw-rule"
        aria-label={t("감시 규칙 수정", "Edit watch rule")}
        onClick={() => setEditing(true)}
      >
        <span className="card-head">
          <span className="nw-coin">
            <TokenIcon token="BTC" size={29} /> BTCUSDT <small>{t("격리", "Isolated")}</small>
          </span>
          <span className="nw-edit">
            {t("수정", "Edit")}
            <IconChevronRight size={15} />
          </span>
        </span>
        <span className="nw-pair">
          <span>{t("청산가까지 거리", "Gap to liquidation")}</span>
          <b>
            {threshold}% {t("이하", "or less")}
          </b>
        </span>
        <span className="nw-pair">
          <span>{t("끝나는 시각", "Watch until")}</span>
          <b>{until}</b>
        </span>
        <span className="nw-pair">
          <span>{t("알림 방식", "Alert")}</span>
          <b>{description}</b>
        </span>
      </button>
      {editing && (
        <RuleEditor
          initial={rule}
          mode={s.mode}
          onSave={(next) => {
            setDraft(next);
            setConsent(false);
            setEditing(false);
            toast(
              t(
                `규칙 저장됨 · 감시는 아직 꺼져 있어요 · ${next.continuous ? "직접 끌 때까지" : next.end + "까지"} ${next.threshold}%`,
                `Saved · Watch still off · ${next.continuous ? "until stopped" : "until " + next.end} at ${next.threshold}%`,
              ),
            );
          }}
          close={() => setEditing(false)}
        />
      )}
      {arm !== "push" && s.mode !== "shadow" && (
        <p className="nw-note">
          {t(
            "먼저 알리고 응답이 없으면 전화할게요. 1% 이하면 기다리지 않고 다시 확인해요.",
            "I’ll alert you first and call if you don’t respond. At 1% I recheck immediately.",
          )}
        </p>
      )}
      {!simulated(s.mode) && (
        <>
          <button disabled={busy} className="btn is-ghost wide" onClick={() => void inspect()}>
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
                    (distance(check) <= threshold && tel
                      ? t(
                          " · 청산 위험 경고 기준에 도달했어요. 시작하면 전화가 올 수 있어요.",
                          " · Liquidation alert threshold reached. Starting the watch may trigger a call.",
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
        <button className="btn is-ghost wide" onClick={() => void subscribe()}>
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
                "로 설정한 시간 동안 자동 전화 수신 및 외부 음성 처리에 동의해요. '오늘 감시 끄기'로 철회할 수 있어요.",
              "I consent to automated calls to my phone ending in " +
                v.config?.phone +
                " and third-party speech processing. Stop the watch to revoke.",
            )}
          </span>
        </label>
      )}
      {!simulated(s.mode) && (
        <label className="nw-check">
          <input type="checkbox" checked={backup} onChange={(e) => setBackup(e.target.checked)} />
          <span>
            {s.mode === "shadow" ? t("관찰 전용에서는 발신하지 않아요. 거래소 경고와 기기 알람을 따로 켜 두었어요.", "No calls in observation mode. I have enabled exchange alerts and a separate alarm.") : t(
              "Banns는 보조 알람이에요. 전화가 늦거나 안 올 수 있어서, 거래소 앱의 청산 경고 알림과 휴대폰 알람을 따로 켜 두었어요.",
              "Banns is a second alarm. A call can be late or not come, so I have my exchange's liquidation alerts and a phone alarm on as well.",
            )}{" "}
            <a href={DOCS + "TERMS.ko.md"} target="_blank" rel="noreferrer">
              {t("이용약관", "Terms")}
            </a>{" "}
            ·{" "}
            <a href={DOCS + "PRIVACY.ko.md"} target="_blank" rel="noreferrer">
              {t("개인정보 처리방침", "Privacy")}
            </a>
          </span>
        </label>
      )}
      {!simulated(s.mode) && (
        <ul className="nw-needs" aria-label={t("시작 전에 필요한 것", "Needed before starting")}>
          <li className={ready ? "is-ok" : ""}>
            {ready ? <IconCheck size={15} /> : <span className="nw-needs-dot" />}
            {ready
              ? t("바이낸스 포지션 확인됨 (1분마다 다시 확인)", "Binance position checked (rechecked every minute)")
              : working
                ? t("바이낸스 포지션 확인 중…", "Checking your Binance position…")
                : t("바이낸스 포지션 확인 안 됨: 위 결과를 보세요", "Binance position not confirmed: see the result above")}
          </li>
          {s.mode === "live" && (
            <li className={v.config?.push ? "is-ok" : ""}>
              {v.config?.push ? <IconCheck size={15} /> : <span className="nw-needs-dot" />}
              {t("이 기기 푸시 켜기", "Push on this device")}
            </li>
          )}
          <li className={backup ? "is-ok" : ""}>
            {backup ? <IconCheck size={15} /> : <span className="nw-needs-dot" />}
            {t("거래소 알림·휴대폰 알람도 켜 둠 (위 체크)", "Exchange alerts and phone alarm on too (above)")}
          </li>
          {tel && (
            <li className={consent ? "is-ok" : ""}>
              {consent ? <IconCheck size={15} /> : <span className="nw-needs-dot" />}
              {t("자동 전화 동의 (위 체크)", "Consent to automated calls (above)")}
            </li>
          )}
        </ul>
      )}
      <button
        className="btn is-yellow wide"
        disabled={
          busy ||
          !ready ||
          !end ||
          Number(threshold) < 1 ||
          Number(threshold) > 3 ||
          (tel && !consent) ||
          (!simulated(s.mode) && !backup) ||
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
            backup: simulated(s.mode) || backup,
            origin: nano ? "nano" : "direct",
          }).then((ok) => {
            if (ok) setDraft();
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
  // The demo's mark follows the live BTC price; a server-side rehearsal keeps the sample price.
  const base = v.base ?? DEMO_MARK;
  const at = (pct: number) => demoLiq(pct, base);
  const [mark, setMark] = useState(String(o?.mark ?? base)),
    [liq, setLiq] = useState(String(o?.liq ?? at(6))),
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
    <section className="card nw-panel">
      <h2>
        <IconWave size={19} />
        {t("가상 계좌로 연습하기", "Try a scenario")}
      </h2>
      <p>{t("표시가격이나 예상 청산가를 바꿔 보세요.", "Change the mark or the liquidation estimate.")}</p>
      <div className="nw-scenes">
        {(
          [
            [at(2), t("위험 진입", "Breach"), "2%"],
            [at(4.5), t("위험 해소", "Recovery"), "4.5%"],
            [at(0.5), t("긴급 진입", "Urgent"), "0.5%"],
          ] as const
        ).map(([l, x, d]) => (
          <button key={l} onClick={() => set(base, l)} aria-pressed={o?.liq === l && o?.mark === base}>
            <strong>{d}</strong>
            {x}
          </button>
        ))}
      </div>
      <div className="nw-options">
        <button onClick={() => set(Math.round(at(6) / 0.98), at(6))}>{t("시세 하락", "Mark falls")} · 2%</button>
        <button onClick={() => set(base, at(6))}>{t("초기값", "Baseline")}</button>
        <button onClick={() => set(base, at(6), "unavailable")}>{t("연결 끊김", "Feed lost")}</button>
        <button onClick={() => set(base, at(6), "closed")}>{t("포지션 종료", "Flat")}</button>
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
/**
 * What a real Banns call looks like, shown while the watch is on: an impostor can fake the caller ID
 * and the voice, but not the four digits that only this app shows and only the real call reads out.
 */
/** The drafts of the terms and the privacy policy, in the repository. */
const DOCS = "https://github.com/mycyi1994-hash/PROJECT-BANNS/blob/claude/bold-cori-1zsa47/docs/";
function Expected({ from }: { from?: string }) {
  return (
    <p className="nw-expect">
      {t(
        (from ? `Banns 전화와 문자는 끝자리 ${from} 번호로만 와요. ` : "") +
          "전화는 네 자리 통화 번호를 읽어 주고, 그 번호는 이 앱에 직접 넣어요. 전화나 문자로 키·비밀번호·인증번호·송금을 요구하면 Banns가 아니에요. 끊고 거래소 앱을 여세요.",
        (from ? `Banns calls and texts come only from a number ending ${from}. ` : "") +
          "A call reads you a four-digit call number, which you type into this app yourself. A call or text that asks for keys, passwords, codes or a transfer is not Banns. Hang up and open your exchange app.",
      )}
    </p>
  );
}
function Active({ s, act, stale, from, callsLeft }: { callsLeft?: number; s: State; act: Act; stale: boolean; from?: string }) {
  const r = latest(s),
    bad = stale || s.health === "degraded" || s.health === "unsupported";
  const { due, remain, inside: open, again, reason } = callStatus(s, callsLeft);
  return (
    <section className={"card nw-panel " + (bad ? "nw-bad" : "")}>
      <h2>
        <IconBell size={19} />
        {bad
          ? t("직접 계좌를 확인하세요", "Check your account")
          : due
            ? t("청산 위험 경고 · 발신 전 재확인", "Liquidation risk alert · rechecking")
            : open
              ? t("청산 위험 경고", "Liquidation risk alert")
              : t("감시 중", "Active watch")}
      </h2>
      <p>
        {s.rule.continuous ? t("직접 끌 때까지", "Until stopped") : ruleEnd(s) + t(" KST까지", " KST")} · {t("기준", "Line")}{" "}
        {s.rule.threshold}% · {reason === "shadow" ? t("관찰 전용 · 전화 없음", "Observe only · no calls") :
        reason === "push" ? t("알림만", "Alerts only") : reason === "quota" ? t("발신 한도 소진", "No calls left") :
        reason === "ending" ? t("종료 임박 · 발신 불가", "Ending soon · no call") :
        s.rule.delay + t("초 뒤 재확인 · 1% 이하는 즉시", "s to recheck · immediate at 1%")}
      </p>
      {bad ? (
        <p>
          {t(
            "최신 값 또는 계좌 모드를 확인할 수 없어요. 거래소에서 직접 확인하세요.",
            "Fresh data or a supported mode could not be verified. Numbers are withheld.",
          )}
        </p>
      ) : (
        due && (
          <>
            <div className="nw-count" aria-hidden="true">{remain}{t("초", "s")}</div>
            <p>
              {t(
                `${remain}초 뒤에도 청산가까지 거리가 ${s.rule.threshold}% 이하면 발신을 시도해요. 그 전에 거리가 이보다 커지거나 아래에서 확인하면 걸지 않아요.`,
                `In ${remain}s, I’ll try to call if the gap is still ${s.rule.threshold}% or less and you haven’t acknowledged the alert.`,
              )}
            </p>
            <p className="sr-only" role="status">
              {t("청산 위험 경고입니다. 발신 전에 거리를 다시 확인해요.", "Liquidation risk alert. I’ll check the gap again before calling.")}
            </p>
          </>
        )
      )}
      {s.logs[0] && (
        <p role="status">
          {kstTime(s.logs[0].at)} · {eventName(s.logs[0].kind)}
        </p>
      )}
      {r?.screenAt && !r.acknowledged && (
        <p role="status">{t("전화는 끊었어요. 위험을 확인하면 아래 버튼을 눌러 주세요.", "Call ended. Acknowledge below after reviewing the risk.")}</p>
      )}
      {r && !r.acknowledged && (
        <button className="btn is-yellow wide" onClick={() => void act({ type: "ack", id: r.id })}>
          <IconCheck size={17} />
          {!due
            ? t("알겠어요", "Got it")
            : t("확인했어요 · 이번 전화 차단", "Acknowledge · silence this call")}
        </button>
      )}
      {r && !r.acknowledged && r.finished && again && (
        <p>
          {t(
            "전화는 끝났어요. '알겠어요'를 누르기 전까지 이 위험은 열려 있어요. 더 가까워져서 1% 안으로 들어오면 한 번 더 전화해요.",
            "The call ended. This alert stays open until you acknowledge it. If it newly gets within 1%, I'll call once more.",
          )}
        </p>
      )}
      {pstn(s.mode) && !reason && <Expected from={from} />}
      {r?.acknowledged && (
        <p>
          {again
            ? t(
                "확인했어요. 위험이 사라진 건 아니에요. 감시는 계속되고, 더 가까워져서 1% 안으로 들어오면 한 번 더 전화해요.",
                "Acknowledged. The risk may still be there. The watch keeps going, and I'll call once more if it newly gets within 1%.",
              )
            : t("확인했어요. 위험이 사라진 건 아니에요. 감시는 계속돼요.", "Acknowledged. The risk may still be there. The watch keeps going.")}
        </p>
      )}
      {r?.before && simulated(s.mode) && s.current && <Quiz key={r.id} s={s} act={act} r={r} />}
      {r?.finished && <RatingRow r={r} act={act} />}
      <StopWatch act={act} />
    </section>
  );
}

/** Turning the watch off asks once: one stray tap must not silence the night. */
function StopWatch({ act }: { act: Act }) {
  const [asking, setAsking] = useState(false);
  if (!asking)
    return (
      <button className="btn is-ghost wide" onClick={() => setAsking(true)}>
        {t("오늘 감시 끄기", "Turn off tonight's watch")}
      </button>
    );
  return (
    <div className="nw-confirm" role="group" aria-label={t("감시 끄기 확인", "Confirm turning off")}>
      <p>{t("끄면 오늘 밤에는 전화가 오지 않아요.", "Once it is off, no call will come tonight.")}</p>
      <div className="nw-actions">
        <button className="btn is-ghost" onClick={() => setAsking(false)}>
          {t("계속 감시", "Keep watching")}
        </button>
        <button className="btn is-danger" onClick={() => void act({ type: "stop" })}>
          {t("끄기", "Turn off")}
        </button>
      </div>
    </div>
  );
}

function Welcome({ s, scenario }: { s: State; scenario: "mark" | "liq" }) {
  return (
    <div className="nw-welcome">
      <div className="nw-stage" aria-hidden="true">
        <IconMoon size={30} />
        <span />
        <span />
        <span />
        <span />
        <Character color="#fcd535" size={128} listening />
      </div>
      <h1>{t("오늘 밤, 제가 지켜볼까요?", "Shall I keep watch tonight?")}</h1>
      <p>
        {s.mode === "demo"
          ? scenario === "mark"
            ? t("BTC 표시가격이 떨어져 청산가까지 6%에서 2%로.\n통화 중 “지금은?”이라고 물어보세요.", "The mark falls. The gap drops from 6% to 2%. Ask “How about now?” on the call.")
            : t("표시가격은 그대로, 청산가까지 6%에서 2%로.\n통화 중 “왜 전화했어?”라고 물어보세요.", "The mark stays flat. The gap drops from 6% to 2%. Ask “Why call?”")
          : s.mode === "shadow"
            ? t("발신 없이 감시해요. 표시가격이 그대로일 때도 청산 위험이 커지는지 기록에서 확인하세요.", "Monitor silently. Review how often the estimate moves while the mark stays flat.")
            : t("등록한 번호로 전화해요. 네 자리를 입력하고 듣거나, 전화를 끊고 화면으로 보세요.", "On your phone, enter the four digits in the app to listen, or end the call and read the alert.")}
      </p>
    </div>
  );
}

/**
 * The watch is for leveraged (futures) positions: a spot holding has no liquidation price to watch.
 * Spot holders are sent to the talk-through, which helps them before a buy.
 */
function SpotNote() {
  const { ask } = useApp();
  return (
    <p className="nw-spot">
      {t(
        "현물만 거래하시나요? ",
        "Trading spot only? ",
      )}
      <button className="link" onClick={() => ask(TALK_FIRST())}>
        {t("사기 전에 같이 짚어 보기", "Talk a buy through first")}
      </button>
    </p>
  );
}

function Locked() {
  const [key, setKey] = useState("");
  const { locked, login, stale, setup, refresh } = useWatch();
  const { go } = useApp();
  // Arriving here right after the last setup step: ask now instead of waiting for the slow poll.
  const [checking, setChecking] = useState(setup);
  useEffect(() => {
    if (!setup) return;
    let live = true;
    void refresh().finally(() => live && setChecking(false));
    return () => {
      live = false;
    };
  }, []);
  return (
    <section className="nw-gate">
      <Character color="#fcd535" size={128} />
      {setup && checking ? (
        <p role="status">{t("연결 상태를 확인하는 중이에요…", "Checking your connections…")}</p>
      ) : setup ? (
        <>
          <p>{t("감시를 켜기 전에 남은 연결이 있어요.", "A few connections are left before the watch can run.")}</p>
          <button className="btn is-yellow wide" onClick={() => go("connect")}>
            {t("남은 연결 마치러 가기", "Finish the remaining steps")}
          </button>
        </>
      ) : locked ? (
        <>
        {multiUser && <Join />}
        {/* The single-user server's operator token: not for people who joined with an invite. */}
        <details hidden={multiUser} className="nw-admin">
          <summary>{t("운영자 접속 코드로 열기", "Open with an operator token")}</summary>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void login(key);
              setKey("");
            }}
          >
            <label>
              {t("서버 접속 코드", "Server access token")}
              <input type="password" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" required />
            </label>
            <button className="btn is-ghost wide">{t("잠금 해제", "Unlock")}</button>
          </form>
        </details>
        </>
      ) : (
        <p role="status">
          {stale
            ? t("감시 서버에 다시 연결하고 있어요.", "Reconnecting to your watch…")
            : t("감시 서버에 연결 중…", "Connecting to watch server…")}
        </p>
      )}
    </section>
  );
}

export function NightWatch() {
  const { view: page, go, toast } = useApp();
  const { view: v, act, stale, down, busy, error, setError, draft, setDraft } = useWatch();
  const s = v?.state;
  const [scenario, setScenario] = useState<"liq" | "mark">("liq");
  const proposal = s && learn(s).suggest;
  useEffect(() => {
    if (page === "watch") document.querySelector(".nw.page")?.parentElement?.scrollTo(0, 0);
  }, [page, s?.active, s?.records[0]?.screenAt]);
  const edit: Act = async (action) => {
    const ok = await act(action);
    if (ok && (action.type === "suggestion" || action.type === "erase" || action.type === "example")) {
      setDraft();
      if (action.type === "suggestion") toast(t("다음 감시부터 30초 기다릴게요.", "I’ll wait 30 seconds next time."));
    }
    return ok;
  };
  const problem = down
    ? t(
        "30초 넘게 감시 상태가 갱신되지 않았어요. 거래소 알림을 직접 확인하세요.",
        "No fresh watch update for over 30 seconds. Check your exchange alerts.",
      )
    : stale
    ? t("서버 연결이 끊겼어요. 거래소에서 직접 확인해 주세요.", "Connection lost. Check the exchange directly.")
    : error;
  return (
    <div className="page nw">
      {problem && (
        <button className="nw-warning" role="alert" onClick={() => setError("")}>
          <IconAlert size={18} />
          {problem}
        </button>
      )}
      {!v || !s ? (
        <Locked />
      ) : (
        <>
          {(s.mode !== "demo" || s.active || page !== "watch") && (
            <div className="nw-mode">
              <span className={"nw-tag" + (pstn(s.mode) ? " is-phone" : "")}>{modeName(s)}</span>
              {v.config?.callsLeft !== undefined && (
                <small>
                  {t(
                    "24시간 내 " + v.config.callsLeft + "회 남음 · 최대 2분",
                    v.config.callsLeft + " calls left in 24h · 2 min each",
                  )}
                </small>
              )}
            </div>
          )}
          {page === "watchHistory" ? (
            <History s={s} act={edit} />
          ) : page === "watchInsights" ? (
            <Insights s={s} act={edit} />
          ) : (
            <>

              {proposal && !s.active && (
                <button className="nw-proactive" onClick={() => go("watchInsights")}>
                  <IconBulb size={20} />
                  <span>
                    {t(
                      "최근 기록을 보니 30초 기다리면 불필요한 전화가 줄어들 것 같아요.",
                      "Waiting 30 seconds could avoid some unnecessary calls.",
                    )}
                  </span>
                  <IconChevronRight size={16} />
                </button>
              )}
              {s.active ? (
                <>
                  <Position v={v} stale={stale} />
                  <Active s={s} act={act} stale={stale} callsLeft={v.config?.callsLeft} from={v.config?.from} />
                  {simulated(s.mode) && <Lab v={v} act={act} />}
                </>
              ) : (
                <>
                  <div className="watch-start">
                    <section className="watch-hero">
                      <Welcome s={s} scenario={scenario} />
                      {s.mode === "demo" && (
                        <div className="nw-scenarios" role="group" aria-label={t("통화 시나리오", "Call scenario")}>
                          <button aria-pressed={scenario === "liq"} onClick={() => setScenario("liq")}>{t("청산가 변동", "Estimate moves")}</button>
                          <button aria-pressed={scenario === "mark"} onClick={() => setScenario("mark")}>{t("시세 하락", "Mark falls")}</button>
                        </div>
                      )}
                      {s.mode === "demo" && (
                        <button
                          className="nw-try btn is-yellow wide"
                          disabled={busy || stale}
                          onClick={() => {
                            // The shortcut uses its own five-minute rule. Preserve the user's configuration.
                            const previous = {
                              end: ruleEnd(s),
                              threshold: s.rule.threshold,
                              delay: s.rule.delay,
                              arm: s.rule.arm,
                              ...draft,
                            };
                            void act({ type: "walkthrough", scenario, lang: getLang(), origin: nano ? "nano" : "direct" }).then(
                              (ok) => {
                                if (ok) setDraft(previous);
                              },
                            );
                          }}
                        >
                          <IconWave size={19} />
                          {t("모의 전화 바로 체험", "Try a simulated call")}
                        </button>
                      )}
                      {s.mode === "demo" && (
                        <small className="nw-skip">
                          {t(
                            "가상 계좌 · 기준 3% · 대기 15초 건너뛰기",
                            "The shortcut uses a 3% limit and skips the 15s wait.",
                          )}
                        </small>
                      )}
                    </section>
                    <Rules key={s.revision} v={v} />
                  </div>
                  <SpotNote />
                  {s.records[0] && (!s.records[0].rating || Date.now() - s.records[0].began < 86400000) && (
                    <section className="card nw-panel">
                      <h2>{t("지난 알림", "Last alert")}</h2>
                      <CallSummary r={s.records[0]} act={act} compact />
                      <button className="btn is-ghost wide" onClick={() => go("watchHistory")}>
                        {t("시간순으로 보기", "See what happened, in order")}
                      </button>
                    </section>
                  )}
                </>
              )}
              <div className="nw-links">
                <button className="nw-item" onClick={() => go("watchHistory")}>
                  <IconList size={20} />
                  {t("감시 기록", "Watch history")}
                  <span aria-hidden="true">{s.records.length || ""}</span>
                  <IconChevronRight size={16} />
                </button>
                <button className="nw-item" onClick={() => go("watchInsights")}>
                  <IconBulb size={20} />
                  {t("개인화", "Insights")}
                  <span aria-hidden="true">{proposal ? t("새 제안", "New suggestion") : ""}</span>
                  <IconChevronRight size={16} />
                </button>
              </div>
              <p className="fine nw-foot">
                <IconLock size={14} />
                {t(
                  "읽기 전용 · 수신이나 청산 방지를 보장하지 않아요.",
                  "Read only · Delivery and protection aren’t guaranteed.",
                )}
              </p>
            </>
          )}
        </>
      )}
    </div>
  );
}
