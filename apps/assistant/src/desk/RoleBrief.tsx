import { ArrowUpRight, ChevronRight, MessageSquareText, UsersRound } from "lucide-react";
import type { ReactNode } from "react";
import { t } from "../i18n";
import type { Person } from "./crew";
import { number, type Evidence } from "./Evidence";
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

function ReferenceQuote({ e, source, time }: { e: Evidence; source: string; time: string }) {
  const { size, quote } = e;
  return (
    <div className="marketReference">
      <h2>
        WBNB / USDT <small>{source}</small>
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
      <dl aria-live="polite">
        <div>
          <dt>{t("예상 수령액", "Estimated output")}</dt>
          <dd>{quote ? number(quote.out, quote.out < 0.01 ? 8 : 4) : "—"} USDT</dd>
        </div>
        <div>
          <dt>{t("평균 단가", "Average per WBNB")}</dt>
          <dd>{quote ? number(quote.out / Number(size), 5) : "—"} USDT</dd>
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
        PancakeSwap V2 · BSC #{e.pool.block} · {time}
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
  const reviews = (
    <section className="marketHistory">
      <h2>
        {t("함께 검토한 기록", "Shared reviews")} {history.length > 0 && <small>{history.length}</small>}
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
        <p>
          {t(
            "이 직원과 나눈 대화와 저장한 회의 기록이 여기에 표시됩니다.",
            "Conversations and saved reviews with this teammate will appear here.",
          )}
        </p>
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
          <textarea
            id="brief-text"
            rows={4}
            maxLength={180}
            value={draft.text}
            onChange={(event) => change({ ...draft, text: event.target.value })}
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
        {isPool ? <ReferenceQuote e={market} source={provenance} time={time} /> : reviews}
      </div>
      {isPool && reviews}
    </div>
  );
}
