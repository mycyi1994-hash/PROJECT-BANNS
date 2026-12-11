import { useEffect, useState } from "react";
import type { Autonomy } from "@banns/core";
import { Chat } from "./components/Chat";
import { Trust } from "./components/Trust";
import { type Lang, LangContext, initialLang, translate } from "./i18n";
import { type Mode, useBanns } from "./useBanns";

type Bi = Record<Lang, string>;

const STATIONS: { name: Bi; sub: Bi; tone: "blue" | "amber" | "red" | "green" | "black" }[] = [
  { tone: "black", name: { en: "You ask", ko: "요청" }, sub: { en: "Your words are the only trusted source.", ko: "신뢰하는 출처는 사용자의 말뿐이에요." } },
  { tone: "blue", name: { en: "Model proposes", ko: "모델 제안" }, sub: { en: "Claude plans tool calls. Web pages and email come back fenced as untrusted data.", ko: "Claude가 도구 호출을 계획해요. 웹·메일 내용은 비신뢰 데이터로 감싸서 돌려줘요." } },
  { tone: "blue", name: { en: "Schema check", ko: "형식 검사" }, sub: { en: "Unknown tools and malformed arguments stop here.", ko: "모르는 도구나 잘못된 인자는 여기서 멈춰요." } },
  { tone: "red", name: { en: "Data-flow check", ko: "출처 검사" }, sub: { en: "A payee or recipient that only appeared in untrusted content is denied outright.", ko: "비신뢰 콘텐츠에서만 나온 수취인·수신자는 즉시 거부돼요." } },
  { tone: "amber", name: { en: "Policy", ko: "정책" }, sub: { en: "allow, bann or deny, by action kind, amount, counterparty and your autonomy level.", ko: "행동 종류·금액·상대·자율성 단계로 허용/공고/거부를 정해요." } },
  { tone: "amber", name: { en: "Bann on your phone", ko: "폰에서 공고 승인" }, sub: { en: "You sign the exact scope with Ed25519 + ML-DSA-65. Change one byte and it fails.", ko: "정확한 범위에 Ed25519 + ML-DSA-65로 서명해요. 1바이트만 바뀌어도 실패해요." } },
  { tone: "green", name: { en: "Vault enforces", ko: "볼트가 강제" }, sub: { en: "BannsVault checks the EIP-712 mandate on-chain: payee, cap, expiry, single use.", ko: "BannsVault가 온체인에서 EIP-712 위임(수취인·상한·만료·1회용)을 검증해요." } },
  { tone: "green", name: { en: "Audit anchored", ko: "감사 앵커" }, sub: { en: "Every step lands in a hash chain whose Merkle root is posted on-chain.", ko: "모든 단계가 해시 체인에 남고, 머클 루트가 온체인에 기록돼요." } },
];

const FIT: { theme: Bi; points: Bi[] }[] = [
  {
    theme: { en: "Security, Privacy & Trust", ko: "보안·프라이버시·신뢰" },
    points: [
      { en: "Hybrid post-quantum approvals (ML-DSA-65, FIPS 204) with crypto-agile verify policy.", ko: "하이브리드 양자내성 승인(ML-DSA-65, FIPS 204)과 암호 민첩성 있는 검증 정책." },
      { en: "Prompt-injection firewall based on data provenance, not on asking the model nicely.", ko: "모델에 부탁하는 방식이 아닌, 데이터 출처 추적 기반 프롬프트 인젝션 방화벽." },
      { en: "Memory encrypted on device; friends' agents share free/busy only.", ko: "기억은 기기에서 암호화, 친구 에이전트와는 빈 시간만 공유." },
    ],
  },
  {
    theme: { en: "Practical AI", ko: "실용 AI" },
    points: [
      { en: "A Pickle-style assistant that books, pays, messages and coordinates with friends' agents.", ko: "예약·결제·메시지·친구 에이전트 조율까지 하는 피클형 개인비서." },
      { en: "Small things run on their own; anything irreversible waits for one tap.", ko: "작은 일은 알아서, 되돌릴 수 없는 일은 한 번의 탭을 기다려요." },
      { en: "Same kernel under any model: scripted demo or Claude Opus 5.5.", ko: "어떤 모델이든 같은 커널: 스크립트 데모 또는 Claude Opus 5.5." },
    ],
  },
  {
    theme: { en: "Programmable Money & Markets", ko: "프로그래머블 머니·마켓" },
    points: [
      { en: "Agent spends from a vault with on-chain limits, not from your card.", ko: "카드가 아니라 온체인 한도가 걸린 볼트에서 결제." },
      { en: "Signed, payee-bound, single-use mandates on BNB Chain; works with ERC-1271 passkey wallets.", ko: "BNB 체인에서 수취인 고정·1회용 서명 위임, ERC-1271 패스키 지갑 지원." },
      { en: "Stablecoin bill splits settled agent-to-agent.", ko: "스테이블코인 더치페이를 에이전트끼리 정산." },
    ],
  },
];

function Mark() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden>
      <path d="M5 4h8a4 4 0 0 1 0 8H5zM5 12h9a4 4 0 0 1 0 8H5z" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinejoin="round" />
    </svg>
  );
}

function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { id: T; text: string; disabled?: boolean; title?: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      <span className="seg-label">{label}</span>
      {options.map((o) => (
        <button key={o.id} role="radio" aria-checked={value === o.id} className={value === o.id ? "on" : ""} disabled={o.disabled} title={o.title} onClick={() => onChange(o.id)}>
          {o.text}
        </button>
      ))}
    </div>
  );
}

export function App() {
  const [lang, setLang] = useState<Lang>(initialLang);
  const b = useBanns(lang);
  const t = (k: Parameters<typeof translate>[1], v?: Record<string, string | number>) => translate(lang, k, v);

  useEffect(() => {
    document.documentElement.lang = lang;
    try {
      localStorage.setItem("banns.lang", lang);
    } catch {
      /* storage unavailable */
    }
  }, [lang]);

  const toggleLang = () => setLang((l) => (l === "en" ? "ko" : "en"));

  return (
    <LangContext.Provider value={lang}>
      <header className="top">
        <div className="brand">
          <span className="brand-mark">
            <Mark />
          </span>
          <div>
            <h1>Banns</h1>
            <p>{t("tagline")}</p>
          </div>
        </div>
        <div className="controls">
          <Segmented<Mode>
            label={t("planner")}
            value={b.mode}
            onChange={b.setMode}
            options={[
              { id: "scripted", text: t("scripted") },
              { id: "claude", text: t("claude"), disabled: !b.claudeAvailable, title: b.claudeAvailable ? undefined : t("claudeOff") },
            ]}
          />
          <Segmented<Autonomy>
            label={t("autonomy")}
            value={b.autonomy}
            onChange={b.setAutonomy}
            options={[
              { id: "guarded", text: t("guarded") },
              { id: "balanced", text: t("balanced") },
              { id: "autopilot", text: t("autopilot") },
            ]}
          />
          <button className="btn ghost" onClick={() => void b.reset()}>
            {t("reset")}
          </button>
          <button className="btn ghost lang-top" onClick={toggleLang} aria-label={lang === "en" ? "한국어로 보기" : "Switch to English"}>
            {lang === "en" ? "한국어" : "English"}
          </button>
        </div>
      </header>

      <main>
        <div className="stage">
          <Chat
            events={b.events}
            busy={b.busy}
            onSend={(x) => void b.send(x)}
            onDecide={(bann, d) => void b.decide(bann, d)}
            isPending={b.isPending}
            modeLabel={b.mode === "claude" ? t("modeClaude") : t("modeScripted")}
            onToggleLang={toggleLang}
          />
          {b.session && <Trust s={b.session} events={b.events} tick={b.tick} bump={b.bump} />}
        </div>

        <section className="how" aria-labelledby="how-title">
          <h2 id="how-title">{t("howTitle")}</h2>
          <p className="lede">{t("howSub")}</p>
          <ol className="line">
            {STATIONS.map((s, i) => (
              <li key={s.name.en} className={`station tone-${s.tone}`}>
                <span className="station-dot" aria-hidden>
                  {i + 1}
                </span>
                <strong>{s.name[lang]}</strong>
                <span>{s.sub[lang]}</span>
              </li>
            ))}
          </ol>
        </section>

        <section className="fit" aria-labelledby="fit-title">
          <h2 id="fit-title">{t("fitTitle")}</h2>
          <div className="fit-cols">
            {FIT.map((f) => (
              <div key={f.theme.en} className="fit-col">
                <h3>{f.theme[lang]}</h3>
                <ul>
                  {f.points.map((p) => (
                    <li key={p.en}>{p[lang]}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="foot">
        <p>{t("footer")}</p>
        <a href="https://github.com/mycyi1994-hash/PROJECT-BANNS">GitHub</a>
      </footer>
    </LangContext.Provider>
  );
}
