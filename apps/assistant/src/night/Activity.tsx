import { useState } from "react";
import { t } from "../i18n";
import { IconBulb, IconCheck, IconMoon } from "../icons";
import {
  attempts,
  changeCounts,
  changeSource,
  type EventKind,
  type Incident,
  type Rating,
  type State,
  distanceText,
  summarize,
  simulated,
} from "@banns/watch/engine";
import { kstTime, price } from "@banns/watch/voice";
import { metrics, exportResults } from "@banns/watch/session";
import type { Act } from "./client";
import { changeLabel } from "./RiskTrace";
import { callReason } from "./reason";

export function eventName(kind: EventKind) {
  const names: Record<EventKind, [string, string]> = {
    armed: ["감시 시작", "Watch started"],
    stopped: ["감시 끔", "Watch off"],
    expired: ["정한 시각이 되어 끝남", "Ended at your time"],
    degraded: ["계좌를 읽지 못함", "Could not read the account"],
    restored: ["다시 읽는 중", "Reading again"],
    unsupported: ["지원하지 않는 계좌 설정", "Unsupported account mode"],
    closed: ["포지션이 닫힘", "Position closed"],
    rearm: ["기준 밖으로 나감 · 다시 지켜봄", "Back outside · watching again"],
    push: ["청산 위험 경고", "Liquidation risk alert"],
    urgent: ["1% 안으로 들어옴", "Came within 1%"],
    screen: ["전화 종료 · 화면으로 전환", "Switched to app"],
    canceled: ["전화 전에 다시 멀어짐 · 전화 안 함", "Moved away before the call · no call"],
    ack: ["'알겠어요' · 계속 지켜봄", "\"Got it\" · still watching"],
    dial: ["발신 조건 확인", "Checking call eligibility"],
    linked: ["전화 받음", "Answered"],
    verified: ["본인 확인", "Identity checked"],
    end: ["통화 끝", "Call ended"],
    missed: ["전화 못 받음", "Missed call"],
    failed: ["전화 연결 실패", "Call failed"],
    pushFailed: ["알림 전달 실패", "Notification failed"],
    texted: ["문자 보냄", "Text sent"],
    textFailed: ["문자 전달 실패", "Text failed"],
    limited: ["발신 조건 미충족 · 생략", "Call skipped due to limits"],
    rated: ["평가 남김", "Rated"],
    applied: ["새 대기 시간 적용", "New delay applied"],
    shadow: ["관찰만 함 · 전화 안 함", "Observe only · no call"],
    gap: ["읽기가 끊김 · 기다림 처음부터", "Reading gap · wait restarted"],
  };
  return t(...names[kind]);
}
const date = (n: number) => new Date(n + 9 * 3600000).toISOString().slice(5, 10);
const rateLabel = (r: Rating) =>
  r === "useful" ? t("필요했어", "Worth it") : r === "late" ? t("늦었어", "Too late") : t("괜한 전화였어", "Not needed");
export function RatingRow({ r, act }: { r: Incident; act: Act }) {
  return (
    <div className="nw-rating">
      <b>{t("이 알림은 어땠나요?", "Was this alert worth it?")}</b>
      <div className="nw-options">
        {(["useful", "noise", "late"] as const).map((rating) => (
          <button
            key={rating}
            aria-pressed={r.rating === rating}
            onClick={() => void act({ type: "rate", id: r.id, rating })}
          >
            {rateLabel(rating)}
          </button>
        ))}
      </div>
    </div>
  );
}
const deliveryText = (d: NonNullable<Incident["delivery"]>) =>
  ({
    pending: t("전화 대기", "Call pending"),
    ringing: t("전화 거는 중", "Ringing"),
    connected: t("전화 받음", "Answered"),
    verified: t("통화 확인됨", "Call verified"),
    ended: t("통화 끝남", "Call ended"),
    missed: t("받았는지 확인 못 함", "Not confirmed as answered"),
    failed: t("전화 연결 실패", "Call failed"),
    screen: t("화면으로 전환", "Switched to app"),
    canceled: t("전화 취소", "Call canceled"),
    limited: t("한도 또는 발신 조건으로 생략", "Skipped due to calling limits"),
    shadow: t("관찰 모드라 실제로 걸지 않음", "Shadow mode: not actually placed"),
  })[d];

/** Why we called, what happened in order, and what was kept afterwards. */
export function CallSummary({ r, act, compact }: { r: Incident; act: Act; compact?: boolean }) {
  const steps: [number, string][] = [[r.began, t(`청산가까지 ${r.rule.threshold}% 이하 · 경고`, `Gap at or below ${r.rule.threshold}% · alert`)]];
  if (r.urgent !== undefined) steps.push([r.urgent, t("1% 안까지 접근", "Within 1%")]);
  const calls = attempts(r);
  calls.forEach(({ at, pct }, i) => {
    const label = i ? t("다시 걸기", "Redialed") : t("발신 시도", "Call attempted");
    steps.push([at, label + (pct === undefined ? "" : " · " + pct.toFixed(2) + "%")]);
  });
  if (r.connected !== undefined) steps.push([r.connected, t("전화 받음", "Answered")]);
  if (r.screenAt !== undefined) steps.push([r.screenAt, t("전화 종료 · 화면으로 전환", "Switched to app")]);
  if (r.verified !== undefined) steps.push([r.verified, t("본인 확인", "Confirmed it was you")]);
  const first = r.firstCheckpoint ?? (r.reacknowledged === undefined ? r.checkpoint : undefined);
  if (r.acknowledged !== undefined)
    steps.push([r.acknowledged, t("확인", "Acknowledged") + (first ? " · " + distanceText(first) : "")]);
  if (r.finished !== undefined) steps.push([r.finished, t("통화 끝", "Call ended")]);
  if (r.reacknowledged !== undefined)
    steps.push([r.reacknowledged, t("다시 확인", "Acknowledged again") + (r.secondCheckpoint ? " · " + distanceText(r.secondCheckpoint) : "")]);
  if (r.recovered !== undefined) steps.push([r.recovered, t("기준 밖으로 회복", "Back outside the line")]);
  if (r.closed !== undefined) steps.push([r.closed, t("기록 닫힘", "Record closed")]);
  steps.sort((a, b) => a[0] - b[0]);
  const after = [
    r.delivery ? deliveryText(r.delivery) : r.called === undefined ? t("전화 없음", "No call") : "",
    r.acknowledged !== undefined ? t("확인함", "Acknowledged") : r.called !== undefined ? t("확인 안 함", "Not acknowledged") : "",
    r.rating ? t("평가: ", "Rated: ") + rateLabel(r.rating) : "",
  ].filter(Boolean);
  return (
    <div className="nw-sum">
      <p className="nw-sum-why">
        <b>{calls.length ? t("왜 전화했나요", "Why we called") : t("왜 전화하지 않았나요", "Why no call")}</b>
        {callReason(r)}
      </p>
      {!compact && (
        <ol className="nw-sum-steps">
          {steps.map(([at, text], i) => (
            <li key={i}>
              <time>{kstTime(at)}</time>
              <span>{text}</span>
            </li>
          ))}
        </ol>
      )}
      <p className="nw-sum-after">
        <b>{t("남은 기록", "What was kept")}</b>
        {after.join(" · ")}
        {t(" · 이 기록은 대기 시간 제안에 쓰여요.", " · This record feeds the wait-time suggestion.")}
      </p>
      {!r.rating && <RatingRow r={r} act={act} />}
    </div>
  );
}

export function History({ s, act }: { s: State; act: Act }) {
  const [detail, setDetail] = useState(false);
  return (
    <div className="nw-grid">
      <section className="card nw-panel">
        <h2>{t("위험 기록", "Incident history")}</h2>
        {!s.records.length && (
          <p>
            {t(
              "기준에 도달하면 여기서 변화와 발신 결과를 볼 수 있어요.",
              "Threshold events and call outcomes will appear here.",
            )}
          </p>
        )}
        {s.records.slice(0, detail ? 200 : 5).map((r) => (
          <article className="nw-incident" key={r.id}>
            <div className="nw-row">
              <b>
                {date(r.began)} · {kstTime(r.began)}
              </b>
              <span className="nw-tag">
                v{r.revision} · {r.rule.threshold}%
              </span>
            </div>
            <h3>
              {r.before && changeSource(r) !== "unknown" ? distanceText(r.before) + " → " : ""}
              {distanceText(r.trigger)} · {r.trigger.side}
            </h3>
            {s.mode !== "rehearsal" || r.score ? <strong>{changeLabel(r)}</strong> : null}
            <p>
              {t("표시가격", "Mark")} {r.before && changeSource(r) !== "unknown" && price(r.before.mark) + " → "}
              {price(r.trigger.mark)}
              <br />
              {t("예상 청산가", "Est. liquidation")} {r.before && changeSource(r) !== "unknown" && price(r.before.liq) + " → "}
              {price(r.trigger.liq)}
            </p>
            <CallSummary r={r} act={act} />
          </article>
        ))}
        {s.records.length > 5 && (
          <button className="btn wide is-ghost" onClick={() => setDetail(!detail)}>
            {detail ? t("접기", "Less") : t("전체 기록", "All incidents")}
          </button>
        )}
      </section>
      <section className="card nw-panel">
        <h2>
          {t("감시 일지", "Watch log")} <small>KST</small>
        </h2>
        {!s.logs.length && <p>{t("아직 시작하지 않았어요.", "No watches yet.")}</p>}
        {s.logs.slice(0, 80).map((e) => (
          <div className="nw-log" key={e.seq}>
            <span>
              {date(e.at)}
              <br />
              {kstTime(e.at)}
            </span>
            <b>{eventName(e.kind)}</b>
            <em>{e.distance !== undefined ? e.distance.toFixed(2) + "%" : "—"}</em>
          </div>
        ))}
      </section>
    </div>
  );
}
function download(s: State) {
  const file = new Blob([JSON.stringify(exportResults(s), null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(file);
  a.download = "banns-" + s.mode + "-metrics.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function Changes({ s }: { s: State }) {
  const counts = changeCounts(s.records);
  const total = Object.values(counts).reduce((sum, n) => sum + n, 0);
  if (!total || s.mode === "rehearsal") return null;
  return (
    <div className="nw-changes">
      <b>{t("처음 위험해졌을 때", "At first crossing")} · {total}{t("건", " events")}</b>
      {([
        ["liq", t("예상 청산가만 변동", "Estimate only")],
        ["mark", t("표시가격만 변동", "Mark only")],
        ["both", t("두 가격 모두 변동", "Both moved")],
        ["none", t("변동 없음", "Neither moved")],
        ["unknown", t("비교 불가", "Unknown")],
      ] as const).map(([key, label]) => (
        <div key={key}><span>{label}</span><meter min="0" max={total} value={counts[key]} aria-label={label} /><b>{counts[key]}</b></div>
      ))}
      <small>{t("예시는 제외해요. 감지 전 5초 안의 조회값과 비교하며 변동 원인은 알 수 없어요.", "Excludes examples. Compared with a reading within 5 seconds. The cause is unknown.")}</small>
    </div>
  );
}

export function Insights({ s, act }: { s: State; act: Act }) {
  const m = summarize(s),
    p = m.learn;
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="nw-grid">
      <div className="nw-stack">
        <section className="card nw-panel">
          <h2>
            <IconMoon size={20} />
            {t("나의 야간 패턴", "Your nights")}
          </h2>
          <p>{t("최근 30일 · 최대 200건", "Last 30 days · up to 200 incidents")}</p>
          {s.records.some((r) => r.example) && (
            <p>
              {t(
                "예시 포함 · 비교 실험에는 집계하지 않아요.",
                "Examples included here are excluded from drill scores.",
              )}
            </p>
          )}
          <div className="nw-stats">
            {[
              [m.nights, t("감시일", "Days")],
              [s.records.length, t("위험 감지", "Incidents")],
              [m.acknowledged, t("직접 확인", "Confirmed")],
              [m.seconds === null ? "—" : m.seconds + "s", t("평균 응답", "Avg. reply")],
            ].map(([n, label]) => (
              <div key={label}>
                <b>{n}</b>
                <small>{label}</small>
              </div>
            ))}
          </div>
          <Changes s={s} />
          <div className="nw-hours" role="img" aria-label={t("시간별 위험 감지", "Breaches by hour")}>
            {m.hours.map((n, i) => (
              <i
                key={i}
                title={i + "h · " + n}
                style={{ height: (n ? 8 + (92 * n) / Math.max(...m.hours) : 4) + "%", opacity: n ? 1 : 0.3 }}
              />
            ))}
          </div>
          <div className="nw-row">
            {["00", "06", "12", "18", "24 KST"].map((h) => (
              <small key={h}>{h}</small>
            ))}
          </div>
          <p>
            {t("필요", "Useful")} {m.useful} · {t("불필요", "Unnecessary")} {m.noise} · {t("늦음", "Late")} {m.late}
          </p>
        </section>
        <section className="card nw-panel nw-insight">
          <h2>
            <IconBulb size={19} />
            {t("반스의 제안", "Banns suggests")}
          </h2>
          {s.rule.delay === 30 ? (
            <p>
              {t(
                "일반 기준 대기 시간은 30초예요. 긴급 기준은 그대로예요.",
                "The standard delay is 30 seconds. The urgent rule is unchanged.",
              )}
            </p>
          ) : (
            <>
              <p>
                {t("평가와 회복 시점이 모두 있는 일반 통화", "Rated calls with a known recovery")} · {p.compared}
              </p>
              {p.compared > 0 && (
                <p>
                  {t(
                    "30초를 기다렸다면 불필요한 전화 " +
                      p.avoided +
                      "건을 줄이고 " +
                      p.delayed +
                      "건은 늦게 걸었을 거예요.",
                    "With a 30s delay, " +
                      p.avoided +
                      " unnecessary calls could have been avoided and " +
                      p.delayed +
                      " calls delayed.",
                  )}
                </p>
              )}
              {!s.records.length ? (
                <p>{t("아직 비교할 감시 기록이 없어요. 전화가 유용했는지 평가해 주시면 대기 시간을 비교해요.", "No alerts to compare yet. Rate calls to review your delay.")}</p>
              ) : p.suggest ? (
                <>
                  <h3>{t("15초에서 30초로 바꿀까요?", "Wait 30s instead of 15s?")}</h3>
                  <p>
                    {t(
                      "위험이 계속되면 최대 15초 더 늦게 전화해요. 긴급 기준 1%는 그대로예요.",
                      "Persistent risk can take up to 15s longer. The 1% urgent rule stays immediate.",
                    )}
                  </p>
                  <button
                    className="btn wide is-yellow"
                    disabled={s.active}
                    onClick={() => void act({ type: "suggestion" })}
                  >
                    {s.active
                      ? t("감시를 마친 뒤 적용 가능", "Finish the watch first")
                      : t("다음 감시에 30초 적용", "Apply 30s to next watch")}
                  </button>
                </>
              ) : (
                <p>
                  {t(
                    "현재 기준을 유지할게요. 관측 공백이나 긴급 상황은 비교에서 제외해요.",
                    "Keep your current rule. Gaps and urgent events are excluded.",
                  )}
                </p>
              )}
            </>
          )}
          {s.mode === "demo" && !s.active && !s.records.length && (
            <button className="btn wide is-ghost" onClick={() => void act({ type: "example" })}>
              {t("가상 기록 3개로 제안 보기", "Try 3 example nights")}
            </button>
          )}
        </section>
      </div>
      <section className="card nw-panel">
        <h2>{t("검증 데이터", "Validation data")}</h2>
        {simulated(s.mode) && (
          <>
            <p>
              {t(
                "60초 이내에 변한 값과 현재 기준 도달 여부를 모두 맞힌 횟수예요. 미응답도 분모에 포함해요.",
                "Correct answers about the change and current status within 60s. All incidents count.",
              )}
            </p>
            {metrics(s).map((m) => (
              <div key={m.arm}>
                <div className="nw-pair">
                <b>
                  {m.arm === "push"
                    ? t("푸시", "Push")
                    : m.arm === "fixed"
                      ? t("고정 안내", "Fixed")
                      : t("대화 전화", "Dialog")}
                </b>
                <strong>
                  {m.correct} / {m.total}
                </strong>
                </div>
                {s.mode === "rehearsal" && m.arm !== "push" && m.total > 0 && (
                  <p className="nw-drill-stats">
                    {t("연결", "Connected")} {m.connected} · {t("인증", "Verified")} {m.verified} · {t("화면 전환", "In app")} {m.switched}
                    {m.arm === "dialog" && " · " + t("분류한 질문이 있는 통화", "Calls with classified questions") + " " + m.withQuestions}
                  </p>
                )}
              </div>
            ))}
          </>
        )}
        <p>
          {t(
            "개별 가격과 계좌 번호를 제외한 집계 및 사건별 결과를 내보내요.",
            "Export outcomes without account IDs or prices.",
          )}
        </p>
        <button className="btn wide is-ghost" onClick={() => download(s)}>
          {t("결과 내려받기", "Export results")} · JSON
        </button>
        <div className="nw-divider" />
        <p>
          {t(
            "감시·발신·확인 기록, 최저 거리, 브리핑과 푸시 등록을 지워요. 발신 한도, 대화와 별도 백업은 남아요.",
            "Clear watch, call and acknowledgment history, lows, briefs and push registration. Quotas, chats and separate backups remain.",
          )}
        </p>
        <button
          disabled={s.active}
          className="nw-delete"
          onClick={() => {
            if (confirm) void act({ type: "erase" });
            setConfirm(!confirm);
          }}
        >
          {confirm ? t("기록 영구 삭제 확인", "Confirm permanent deletion") : t("기록 삭제", "Delete history")}
        </button>
        {confirm && (
          <button className="nw-delete" onClick={() => setConfirm(false)}>
            {t("취소", "Cancel")}
          </button>
        )}
      </section>
    </div>
  );
}
export function Quiz({ s, act, r }: { s: State; act: Act; r: Incident }) {
  const [which, setWhich] = useState<"mark" | "liq" | "both" | "none" | "">("");
  if (changeSource(r) === "unknown")
    return <p>{t("감지 직전 값이 없어 비교할 수 없어요. 이 건은 미응답으로 남아요.", "Prior reading unavailable. This trial stays in the unanswered count.")}</p>;
  if (r.score)
    return (
      <p>
        <IconCheck size={14} />
        {r.score.correct
          ? t("60초 내 정답", "Correct within 60s")
          : t("오답, 시간 초과 또는 통화 미확인", "Incorrect, late or unverified")}
      </p>
    );
  return (
    <details open={s.mode === "rehearsal"}>
      <summary>{t("60초 이해도 확인", "60-second drill")} · {Math.max(0, Math.ceil(60 - (s.now - r.began) / 1000))}{t("초 남음", "s left")}</summary>
      <p>{t("처음에 변한 값은?", "What changed at detection?")}</p>
      <select value={which} onChange={(e) => setWhich(e.target.value as typeof which)}>
        <option disabled value="">{t("하나를 선택하세요", "Select one")}</option>
        <option value="mark">{t("표시가격", "Mark")}</option>
        <option value="liq">{t("예상 청산가", "Liquidation estimate")}</option>
        <option value="both">{t("둘 다", "Both")}</option>
        <option value="none">{t("없음", "Neither")}</option>
      </select>
      <p>{t(`지금도 청산가까지 거리가 ${r.rule.threshold}% 이하인가요?`, `Is the gap to liquidation still ${r.rule.threshold}% or less?`)}</p>
      <div className="nw-options">
        {[true, false].map((inside) => (
          <button disabled={!which} key={String(inside)} onClick={() => which && void act({ type: "score", inside, change: which, id: r.id })}>
            {inside ? t("예", "Yes") : t("아니요", "No")}
          </button>
        ))}
      </div>
    </details>
  );
}
