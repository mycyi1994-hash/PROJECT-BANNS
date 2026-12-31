import { useState } from "react";
import { Check, ArrowUpRight, BookOpen, RefreshCw, UsersRound, ShieldCheck, CircleX } from "lucide-react";
import { locale, t } from "../i18n";
import { estimate, PAIR, readPool, readReceipts } from "./bsc";
import { standalone } from "../night/client";
import snapshot from "./snapshot.json";

export const number = (n: number, d = 2) => n.toLocaleString(locale(), { maximumFractionDigits: d });
const utc = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace("T", " ") + " UTC";
export function useEvidence() {
  const [pool, setPool] = useState(snapshot.pool);
  const [receipts, setReceipts] = useState(snapshot.receipts);
  const [size, amount] = useState("1");
  const [region, checking] = useState<"pool" | "vault">();
  const [error, fail] = useState({ pool: false, vault: false });
  const [readAt, mark] = useState({ pool: 0, vault: 0 });
  async function refresh(kind: "pool" | "vault") {
    if (region) return;
    checking(kind);
    fail((old) => ({ ...old, [kind]: false }));
    try {
      if (kind === "pool") setPool(await readPool());
      else setReceipts(await readReceipts());
      mark((old) => ({ ...old, [kind]: Date.now() }));
    } catch {
      fail((old) => ({ ...old, [kind]: true }));
    } finally {
      checking(undefined);
    }
  }
  const quote = estimate(pool, size);
  const provenance = error.pool
    ? t("이전 조회 · 갱신 실패", "Prior read · refresh failed")
    : readAt.pool
      ? t("직접 조회", "RPC read")
      : t("저장된 조회", "Saved read");
  const line = quote
    ? `BSC #${pool.block} · ${utc(pool.at)} · ${provenance} · PancakeSwap V2 · ${size} WBNB → ≈${number(quote.out, quote.out < 0.01 ? 8 : 4)} USDT · ${t("가격 영향", "Price impact")} ${number(quote.impact, 6)}% · ${t("수수료 가정", "Assumed fee")} 0.25%`
    : "";
  return { pool, receipts, size, amount, region, error, readAt, refresh, quote, line };
}

export type Evidence = ReturnType<typeof useEvidence>;

// Every conversion uses the same signed display precision as the comparison rows.
export function signed(value: number, digits = 5) {
  if (!value) return "0";
  return (
    (value < 0 ? "−" : "+") +
    (Math.abs(value) < 10 ** -digits ? "<" + number(10 ** -digits, digits) : number(Math.abs(value), digits))
  );
}

export function RefreshRead({ e, kind }: { e: Evidence; kind: "pool" | "vault" }) {
  const updating = e.region === kind;
  if (standalone) return <small className="offlineRead">{t("오프라인", "Offline")}</small>;
  return (
    <button
      className="ds-btn refreshRead"
      aria-label={updating ? t("조회 중", "Reading…") : t("다시 조회", "Refresh")}
      aria-busy={updating}
      disabled={!!e.region}
      onClick={() => void e.refresh(kind)}
    >
      <RefreshCw size={15} />
      {updating ? t("조회 중", "Reading…") : t("다시 조회", "Refresh")}
    </button>
  );
}

function Status({ e, kind }: { e: Evidence; kind: "pool" | "vault" }) {
  const when = e.readAt[kind];
  return (
    <>
      <div className="ds-status">
        <div aria-live="polite">
          <b>
            {e.error[kind]
              ? t("이전 조회", "Previous read")
              : when
                ? t("직접 조회 완료", "RPC read complete")
                : t("저장된 실조회 기록", "Saved RPC read")}
          </b>
          <small>{utc(when || Date.parse(snapshot.observed))}</small>
        </div>
        <RefreshRead e={e} kind={kind} />
      </div>
      {e.error[kind] && (
        <p role="alert">
          {t(
            "RPC 검증 실패. 아래는 이전 기록입니다. 네트워크와 체인을 확인하세요.",
            "RPC check failed. Showing the previous record. Check your connection and network.",
          )}
        </p>
      )}
    </>
  );
}

function dollar(value: number) {
  if (value > 0 && value < 0.00000001) return "<0.00000001";
  return number(value, value > 0 && value < 0.01 ? 8 : 4);
}

export function PoolPanel({ e, meet, log }: { e: Evidence; meet: () => void; log: () => void }) {
  const { pool, quote, size, amount } = e;
  // Express the input-token fee in USDT at the pre-trade spot. These two
  // deductions are disjoint. Their sum reconciles spot notional to net output.
  const spotValue = quote ? quote.spot * Number(size) : 0;
  const fee = spotValue * 0.0025;
  const priceCost = quote ? Math.max(0, spotValue - fee - quote.out) : 0;
  return (
    <>
      <div className="poolInfo">
        <div className="liquidityIntro">
          <h3>WBNB / USDT</h3>
          <small>PancakeSwap V2 · BSC 56</small>
        </div>
        <Status e={e} kind="pool" />
      </div>
      <div className="liquidityGrid">
        <div className="tradePreview">
          <label>
            {t("모의 매도 수량", "Hypothetical size")} · WBNB
            <input
              inputMode="decimal"
              maxLength={16}
              value={size}
              aria-invalid={!quote}
              onChange={(ev) => amount(ev.target.value)}
            />
          </label>
          {!quote && (
            <p role="alert">
              {t(
                "0보다 큰 수량을 입력하세요. 정수 7자리, 소수 8자리까지 지원합니다.",
                "Enter a positive amount with up to 7 whole digits and 8 decimals.",
              )}
            </p>
          )}
          <div className="ds-box ink-result" aria-live="polite" aria-atomic="true">
            <div>
              {t("예상 수령액", "Estimated output")}
              <b>
                {quote ? dollar(quote.out) : "—"} <span>USDT</span>
              </b>
            </div>
            <div>
              {t("현물가 환산액", "At spot price")}
              <b>{quote ? dollar(spotValue) : "—"}</b>
            </div>
            <div>
              {t("수수료", "Fee")} · 0.25%
              <b>{quote ? "−" + dollar(fee) : "—"}</b>
            </div>
            <div>
              {t("가격 영향", "Impact")}
              {quote ? " · " + number(quote.impact, 6) + "%" : ""}
              <b>{quote ? "−" + dollar(priceCost) : "—"}</b>
            </div>
          </div>
        </div>
        <section className="ds-depth">
          <h4>
            {t("수량별 평균 단가", "Average price by size")} <small>USDT / WBNB</small>
          </h4>
          <div className="depthHeader">
            <span>WBNB</span>
            <span>{t("단가", "Avg price")}</span>
            <span>{t("단가 차이", "Difference")}</span>
            <span>{t("가격 영향", "Impact")}</span>
          </div>
          <Depth e={e} />
          <p className="priceBasis">
            {quote ? (
              <>
                {t("기준 단가", "Baseline")} <b>{number(quote.out / Number(size), 5)} USDT</b> · {size} WBNB
              </>
            ) : (
              t("수량을 골라 기준을 바꾸세요.", "Select a size as your baseline.")
            )}
          </p>
        </section>
      </div>
      <small className="poolAssumptions">
        {t(
          "수령액과 단가는 수수료 차감 후, 가격 영향은 수수료 제외 기준입니다. 가스비는 제외하며 계산 후 반올림합니다.",
          "Output and average price are net of the fee. Price impact excludes fees. Gas excluded. Values are rounded after calculation.",
        )}
      </small>
      <details className="ink-source">
        <summary>
          BNB Smart Chain · {t("메인넷", "Mainnet")} 56 · #{pool.block} · {t("산출 근거", "Sources")}
        </summary>
        <div className="ink-proof">
          {quote && (
            <p>
              {t("계산 수령액", "Calculated output")} · {number(quote.out, 8)} USDT
            </p>
          )}
          {quote && (
            <p>
              {t("현물 비율", "Spot ratio")} · {number(quote.spot, 5)} USDT / WBNB
            </p>
          )}
          <div className="ds-links">
            <a target="_blank" rel="noreferrer" href={"https://bscscan.com/block/" + pool.block}>
              #{pool.block}
              <ArrowUpRight />
            </a>
            <a target="_blank" rel="noreferrer" href={"https://bscscan.com/address/" + PAIR}>
              {t("풀 계약", "Pair contract")}
              <ArrowUpRight />
            </a>
          </div>
          <small>
            {t("블록 시각", "Block time")} · {utc(pool.at)}
          </small>
          <div className="ds-stats">
            <div>
              WBNB<b>{number(Number(pool.bnb) / 1e18)}</b>
            </div>
            <div>
              USDT<b>{number(Number(pool.usdt) / 1e18)}</b>
            </div>
          </div>
          <small>
            {t(
              "단일 풀의 일정 곱 모델. 수령액은 수수료 0.25%를 가정하고, 가격 영향은 수수료를 제외합니다. 가스비와 이후 변동은 제외됩니다. 읽기 전용입니다.",
              "Single-pool constant-product estimate. Output assumes a 0.25% fee. Price impact excludes fees. Gas and subsequent moves are excluded. Read only.",
            )}
          </small>
        </div>
      </details>
      <div className="ds-actions ink-fixed">
        <button className="ds-btn" disabled={!quote} onClick={meet}>
          <UsersRound />
          {t("팀 회의", "Team review")}
        </button>
        <button className="ds-btn gold" disabled={!quote} onClick={log}>
          <BookOpen />
          {t("판단 기록", "Log decision")}
        </button>
      </div>
    </>
  );
}

export function VaultPanel({ e, lab }: { e: Evidence; lab: () => void }) {
  return (
    <>
      <div className="ds-eyebrow">BNB Smart Chain · {t("테스트넷", "Testnet")} 97</div>
      <h3>{t("허용된 지급과 거절된 지급", "An accepted and a reverted payment")}</h3>
      <p>
        {t(
          "AI가 설명한 정책이 실제로 지켜졌는지 확인하려면 금고의 실행 결과를 봐야 합니다. 같은 계약에 보낸 두 테스트의 거래 해시, 수신 계약과 상태를 대조합니다.",
          "The vault enforces permissions independently of the assistant. Check two tests against the same contract by transaction hash, destination and receipt status.",
        )}
      </p>
      <Status e={e} kind="vault" />
      {e.receipts.map((r, i) => (
        <a
          className="ds-receipt"
          key={r.hash}
          target="_blank"
          rel="noreferrer"
          href={"https://testnet.bscscan.com/tx/" + r.hash}
        >
          {i ? <CircleX color="#efaa89" /> : <ShieldCheck color="#65dfb8" />}
          <span>
            <b>
              {i
                ? t("미등록 수신처 · 실패", "Unlisted payee · Reverted")
                : t("등록 수신처 · 성공", "Listed payee · Success")}
            </b>
            <small>
              #{r.block} · {r.status} · {r.hash.slice(0, 10)}…{r.hash.slice(-6)}
            </small>
          </span>
          <ArrowUpRight />
        </a>
      ))}
      <p>
        {t(
          "수신처와 실패 사유(PayeeNotAllowed)는 배포 기록에 근거합니다. 영수증은 성공과 실패를 표시합니다. BSC 메인넷 조회, Aster 테스트넷 주문과 별개입니다.",
          "Payee labels and PayeeNotAllowed come from the deployment record. Receipts establish success or failure. This is separate from BSC mainnet reads and Aster testnet orders.",
        )}
      </p>
      <a href={"https://testnet.bscscan.com/address/" + e.receipts[0].vault} target="_blank" rel="noreferrer">
        {t("금고 계약", "Vault contract")}
        <ArrowUpRight />
      </a>
      <button className="ds-btn gold" onClick={lab}>
        {t("방어 테스트 열기", "Open attack lab")}
      </button>
    </>
  );
}

export function Depth({ e }: { e: Evidence }) {
  const sizes = ["0.1", "1", "10", "100"].map((size) => ({ size, ...estimate(e.pool, size)! }));
  const baseline = e.quote && e.quote.out / Number(e.size);
  return (
    <div className="ds-plot">
      {sizes.map((r) => {
        const selected = Number(r.size) === Number(e.size);
        const average = r.out / Number(r.size);
        const delta = baseline === undefined ? undefined : average - baseline;
        return (
          <button
            key={r.size}
            aria-label={r.size + " WBNB"}
            aria-description={number(average, 5) + " USDT / WBNB, " + number(r.impact, 6) + "%"}
            aria-pressed={selected}
            onClick={() => e.amount(r.size)}
          >
            <span>{r.size}</span>
            <span>{number(average, 5)}</span>
            <span>{selected ? <Check size={15} /> : delta === undefined ? "—" : signed(delta)}</span>
            <span>{number(r.impact, 6)}%</span>
          </button>
        );
      })}
    </div>
  );
}
