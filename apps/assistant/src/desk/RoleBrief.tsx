import { ArrowUpRight, ChevronRight, MessageSquareText, UsersRound } from "lucide-react";
import { useState, useRef, type ReactNode } from "react";
import { t } from "../i18n";
import type { Person } from "./crew";
import { number, signed, type Evidence } from "./Evidence";
import { PersonHeader } from "./floor/frame";

export type Brief = { text: string; withPool: boolean };
type Entry = { key: string; name: string; at: number; kind: string; open: () => void };
type Props = {
  person: Person;
  avatar: ReactNode;
  english: boolean;
  tool: string;
  openTool: () => void;
  edit: () => void;
  market: Evidence;
  provenance: string;
  time: string;
  draft: Brief;
  change: (next: Brief) => void;
  chat: () => void;
  meet: () => void;
  history: Entry[];
  date: (when: number) => string;
};

function ReferenceQuote({
  e,
  source,
  time,
  attached,
}: {
  e: Evidence;
  source: string;
  time: string;
  attached: boolean;
}) {
  const { size, quote } = e;
  return (
    <div className="marketReference">
      <h2>
        WBNB / USDT{" "}
        <small className="quoteAttachment" data-included={attached && !!quote}>
          {attached
            ? quote
              ? t("근거 첨부", "Attached")
              : t("수량 확인", "Check amount")
            : t("참고 전용", "Reference only")}
        </small>
      </h2>
      <label>
        {t("매도 수량", "Sell size")}
        <span>
          <input
            aria-label={t("매도 수량", "Sell size")}
            value={size}
            inputMode="decimal"
            maxLength={16}
            aria-invalid={!quote}
            onChange={(event) => e.amount(event.target.value)}
          />
          <b>WBNB</b>
        </span>
      </label>
      <div className="quickSizes" role="group" aria-label={t("수량 선택", "Presets")}>
        {["0.1", "1", "10", "100"].map((q) => (
          <button
            type="button"
            key={q}
            aria-pressed={!!quote && Number(size) === Number(q)}
            onClick={() => e.amount(q)}
          >
            {q}
          </button>
        ))}
      </div>
      <dl aria-live="polite">
        <div>
          <dt>{t("예상 수령액", "Estimated output")}</dt>
          <dd>{quote ? number(quote.out, quote.out < 0.01 ? 8 : 4) : "—"} USDT</dd>
        </div>
        <div>
          <dt>{t("현물 대비 총 차액", "Total vs. spot")}</dt>
          <dd>{quote ? signed(quote.out - quote.spot * Number(size), 4) : "—"} USDT</dd>
        </div>
        <div>
          <dt>{t("평균 단가", "Average per WBNB")}</dt>
          <dd>{quote ? number(quote.out / Number(size), 5) : "—"} USDT</dd>
        </div>
        <div>
          <dt>{t("현물 대비 단가 차이", "Price vs. spot")}</dt>
          <dd>{quote ? signed(quote.out / Number(size) - quote.spot) : "—"} USDT</dd>
        </div>
        <div>
          <dt>{t("가격 영향", "Price impact")}</dt>
          <dd>{quote ? number(quote.impact, 6) + "%" : "—"}</dd>
        </div>
      </dl>
      {!quote && (
        <p role="alert">
          {t(
            "0보다 큰 수량을 입력하세요. 정수 7자리, 소수 8자리까지 가능합니다.",
            "Use a positive amount up to 7 whole digits and 8 decimals.",
          )}
        </p>
      )}
      <small>
        {t(
          "수수료 0.25% 반영 · 가격 영향은 수수료 제외",
          "0.25% fee included in prices, excluded from impact",
        )}
      </small>
      <small>
        {source} · BSC #{e.pool.block} · {time}
      </small>
    </div>
  );
}

export function RoleBrief({
  person,
  avatar,
  english,
  tool,
  openTool,
  edit,
  market,
  provenance,
  time,
  draft,
  change,
  chat,
  meet,
  history,
  date,
}: Props) {
  const isPool = person.job === "pool";
  const needsQuote = isPool && draft.withPool && !market.line;
  const [cleared, undo] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const setQuestion = (text: string) => {
    undo(draft.text);
    change({ ...draft, text });
    input.current?.focus();
  };
  const prompts: Record<Person["job"], string> = {
    pool: t(
      "10 WBNB와 100 WBNB의 수수료와 가격 영향을 비교해 주세요.",
      "Compare fees and price impact for 10 WBNB and 100 WBNB.",
    ),
    rules: t(
      "이 가설이 틀렸다고 볼 수 있는 조건을 정리해 주세요.",
      "What would invalidate this thesis?",
    ),
    watch: t(
      "야간 알림 기준과 재확인 간격을 검토해 주세요.",
      "Review overnight thresholds and repeat intervals.",
    ),
    vault: t(
      "테스트넷에서 성공과 실패한 지급의 차이는 무엇인가요?",
      "What differs between the two testnet payments?",
    ),
    records: t(
      "지난 판단에서 검증이 필요한 가정을 찾아 주세요.",
      "Which assumptions in the previous decision still need evidence?",
    ),
    overview: t(
      "오늘 복기할 판단을 우선순위에 따라 정리해 주세요.",
      "Prioritize the decisions due today.",
    ),
    today: t("이번 주에 점검할 일정과 근거를 정리해 주세요.", "Which events need checking this week?"),
    lab: t(
      "지급 전 수신 계약과 한도를 확인하는 순서를 적어 주세요.",
      "List the contract and limit checks before a payment.",
    ),
    trade: t(
      "모의 포지션의 청산 위험을 점검해 주세요.",
      "Check liquidation risk for the simulated position.",
    ),
    report: t(
      "이번 주 판단 기록의 공통 가정을 확인해 주세요.",
      "Review assumptions shared across this week’s decisions.",
    ),
  };
  const starter = prompts[person.job];
  const reviews = (
    <section className="marketHistory">
      <h2>
        {history.length
          ? t("함께 검토한 기록", "Shared reviews")
          : t("첫 검토 제안", "A question to start with")}{" "}
        {history.length > 0 && <small>{history.length}</small>}
      </h2>
      {history.length ? (
        history.map((item) => (
          <button key={item.key} onClick={item.open}>
            <small>{item.kind}</small>
            <span>{item.name}</span>
            <time>{date(item.at)}</time>
            <ChevronRight size={15} />
          </button>
        ))
      ) : (
        <button
          className="starterAsk"
          disabled={draft.text === starter}
          onClick={() => setQuestion(starter)}
        >
          <span>{starter}</span>
          <small>
            {draft.text === starter
              ? t("입력됨", "Added")
              : draft.text
                ? t("질문 바꾸기", "Replace question")
                : t("초안에 넣기", "Use question")}
          </small>
          <ChevronRight size={15} />
        </button>
      )}
    </section>
  );
  return (
    <div className="studioProfile marketProfile">
      <PersonHeader
        english={english}
        name={person.name}
        role={person.role}
        avatar={avatar}
        edit={edit}
        description={person.prompt}
        actions={
          <button className="studioSoft" onClick={openTool}>
            {tool}
            <ArrowUpRight size={16} />
          </button>
        }
      />
      <div className="roleSession">
        <section className="roleDraft">
          <label htmlFor="brief-text">
            {t(person.name + "에게 요청할 내용", "Brief for " + person.name)}
          </label>
          <div className="questionPad">
            <textarea
              ref={input}
              id="brief-text"
              rows={4}
              maxLength={180}
              value={draft.text}
              onChange={(event) => {
                undo("");
                change({ ...draft, text: event.target.value });
              }}
              placeholder={
                isPool
                  ? t(
                      "예상 단가와 현물가가 얼마나 다른지 비교해 주세요.",
                      "Compare the estimated average with the pool spot price.",
                    )
                  : t(
                      "검토할 질문을 적거나 위 지침으로 시작하세요.",
                      "Write your question or start with the instructions above.",
                    )
              }
            />
            <div className="questionTools">
              {isPool && (
                <label className="attachQuote">
                  <input
                    type="checkbox"
                    checked={draft.withPool}
                    onChange={(event) => change({ ...draft, withPool: event.target.checked })}
                  />
                  {t("풀 조회 결과 포함", "Include pool evidence")}
                </label>
              )}
              <div className="questionReset">
                {cleared ? (
                  <button
                    type="button"
                    onClick={() => {
                      change({ ...draft, text: cleared });
                      undo("");
                      input.current?.focus();
                    }}
                  >
                    {t("되돌리기", "Undo")}
                  </button>
                ) : (
                  draft.text && (
                    <button type="button" onClick={() => setQuestion("")}>
                      {t("지우기", "Clear")}
                    </button>
                  )
                )}
                <small data-full={draft.text.length === 180}>{draft.text.length} / 180</small>
              </div>
            </div>
          </div>
          <div className="personActions">
            <button className="studioMain" disabled={needsQuote} onClick={chat}>
              <MessageSquareText size={16} />
              {t("1:1 대화", "Chat")}
            </button>
            <button className="studioSoft" disabled={needsQuote} onClick={meet}>
              <UsersRound size={16} />
              {t("팀 회의", "Team review")}
            </button>
          </div>
          <small>
            {t("대화는 초안을 확인한 뒤 직접 전송합니다.", "You can edit the draft before sending.")}
          </small>
        </section>
        {isPool ? (
          <ReferenceQuote attached={draft.withPool} e={market} source={provenance} time={time} />
        ) : (
          reviews
        )}
      </div>
      {isPool && reviews}
    </div>
  );
}
