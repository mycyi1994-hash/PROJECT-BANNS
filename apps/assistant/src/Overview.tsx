import { NightLink } from "./NightLink";
import { remote } from "./night/client";
import { useApp } from "./app-context";
import { IconChevronRight, IconMoon } from "./icons";
import { t } from "./i18n";
import { distanceText, valid, type State } from "@banns/watch/engine";
import { kstTime } from "@banns/watch/voice";
import { useWatch } from "./night/WatchContext";
import { greeting, TALK_FIRST } from "./Home";

/** Within this long of now, a watch event counts as "last night". */
const NIGHT = 18 * 3600_000;

/**
 * Home, three things in the order a trader needs them: what happened overnight, the watch for tonight,
 * and a talk before the next trade. The vault, swaps and transfers are not here: they are not the story.
 */
export function Overview() {
  const { go, name, ask } = useApp();
  return (
    <div className="page overview">
      <p className="home-hi">{greeting(name)}</p>
      <LastNight />
      <NightLink />
      <button className="talk-first" onClick={() => ask(TALK_FIRST())}>
        <b>{t("주문 전에 얘기하기", "Talk before you trade")}</b>
        <span>{t("하라 말라 안 해요. 질문 세 개로 같이 정리해요.", "No yes or no. Three questions, one at a time.")}</span>
        <IconChevronRight size={16} />
      </button>
      {!remote && (
        <button className="btn is-ghost wide" onClick={() => go("connect")}>
          {t("내 거래소 연결하기 · 읽기 전용", "Connect my exchange · read only")}
        </button>
      )}
    </div>
  );
}

/** One line on the night: when it called, whether it was acknowledged, and where it stands now. */
export function nightLine(s: State, now: number): string | undefined {
  const records = s.records.filter((r) => now - r.began < NIGHT);
  const ran = s.logs.some((l) => now - l.at < NIGHT);
  if (!records.length && !ran) return undefined;
  const calls = records.reduce(
    (n, r) => n + (r.called !== undefined && r.delivery !== "shadow" ? 1 : 0) + (r.recalled !== undefined && r.delivery !== "shadow" ? 1 : 0),
    0,
  );
  const last = records[records.length - 1];
  const nowGap = s.current && s.health === "ok" && valid(s.current, now) ? distanceText(s.current) : undefined;
  const tail = nowGap ? t(` · 지금 청산가까지 ${nowGap}`, ` · now ${nowGap} from liquidation`) : "";
  if (!last) return t("전화할 일은 없었어요", "No call was needed") + tail;
  const at = kstTime(last.began).slice(0, 5);
  const seen = last.acknowledged !== undefined ? t("확인함", "acknowledged") : t("아직 확인 안 함", "not acknowledged yet");
  return calls
    ? t(`${at} 전화 ${calls}번 · ${seen}`, `${at} · ${calls} call${calls > 1 ? "s" : ""} · ${seen}`) + tail
    : t(`${at} 기준에 닿았지만 전화 전에 회복 · ${seen}`, `${at} limit reached, recovered before a call · ${seen}`) + tail;
}

function LastNight() {
  const { go } = useApp();
  const { view } = useWatch();
  const s = view?.state;
  const line = s && nightLine(s, s.now);
  if (!line) return null;
  return (
    <button className="night-link last-night" onClick={() => go("watchHistory")}>
      <span className="watch-glyph">
        <IconMoon size={19} />
      </span>
      <span>
        <b>{t("밤사이", "Last night")}</b>
        <small>{line}</small>
      </span>
      <IconChevronRight size={16} />
    </button>
  );
}
