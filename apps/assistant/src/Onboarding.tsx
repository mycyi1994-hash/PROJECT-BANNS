import { useEffect, useRef, useState, type ReactNode } from "react";
import { Character } from "./Character";
import { IconArrowUp, IconCheck, IconChevronLeft, IconFinger, IconGlobe, IconShield } from "./icons";
import { getLang, num, setLang, t, useLang } from "./i18n";

export type Profile = {
  name: string;
  email: string;
  experience: "" | "new" | "mid" | "pro";
  assets: string[];
  risk: "" | "sell" | "hold" | "buy";
  /** 24 h clock, e.g. "08:00". */
  briefing: string;
  dailyLimit: number;
  notify?: { briefing: boolean; risk: boolean; blocked: boolean; weekly: boolean };
  voiceReply?: boolean;
};

const DEFAULT: Profile = { name: "", email: "", experience: "", assets: [], risk: "", briefing: "08:00", dailyLimit: 500 };

/** "08:00" → "오전 8:00" / "8:00 AM". */
export function timeLabel(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  const d = new Date(2026, 0, 1, h || 0, m || 0);
  return d.toLocaleTimeString(getLang() === "ko" ? "ko-KR" : "en-US", { hour: "numeric", minute: "2-digit" });
}

export const ASSET_OPTIONS: [string, string, string][] = [
  ["spot", "코인 현물", "Crypto spot"],
  ["perp", "선물·레버리지", "Perps & leverage"],
  ["us", "미국 주식", "US stocks"],
  ["kr", "국내 주식", "Korean stocks"],
  ["etf", "ETF", "ETFs"],
  ["bond", "예금·채권", "Savings & bonds"],
];

type Step = "splash" | "welcome" | "email" | "code" | "name" | "experience" | "assets" | "risk" | "briefing" | "limit" | "creating" | "done";
const SETUP: Step[] = ["name", "experience", "assets", "risk", "briefing", "limit"];

export function Onboarding({ onDone }: { onDone: (p: Profile) => void }) {
  useLang();
  const [step, setStep] = useState<Step>("splash");
  const [history, setHistory] = useState<Step[]>([]);
  const [p, setP] = useState<Profile>(DEFAULT);
  const set = <K extends keyof Profile>(k: K, v: Profile[K]) => setP((x) => ({ ...x, [k]: v }));
  const guest = t("게스트", "Guest");

  useEffect(() => {
    if (step !== "splash") return;
    const id = window.setTimeout(() => setStep("welcome"), 1100);
    return () => clearTimeout(id);
  }, [step]);

  const go = (next: Step) => {
    setHistory((h) => [...h, step]);
    setStep(next);
  };
  const back = () => {
    const prev = history[history.length - 1];
    if (!prev) return;
    setHistory((h) => h.slice(0, -1));
    setStep(prev);
  };
  const skip = () => onDone({ ...p, name: p.name || guest });

  if (step === "splash") {
    return (
      <div className="ob ob-splash" aria-label={t("Banns 시작 중", "Starting Banns")}>
        <div className="logo-mark big" aria-hidden="true">
          <span />
        </div>
      </div>
    );
  }

  const setupIdx = SETUP.indexOf(step);
  const quiet = step === "done" || step === "creating";

  return (
    <div className="ob">
      <header className="ob-top">
        {history.length > 0 && !quiet ? (
          <button className="round-btn" aria-label={t("뒤로", "Back")} onClick={back}>
            <IconChevronLeft />
          </button>
        ) : step === "welcome" ? (
          <button className="lang-btn" onClick={() => setLang(getLang() === "ko" ? "en" : "ko")} aria-label={t("언어 바꾸기", "Change language")}>
            <IconGlobe size={17} /> {getLang() === "ko" ? "English" : "한국어"}
          </button>
        ) : (
          <span />
        )}
        {setupIdx < 0 ? (
          <span />
        ) : (
          <div className="ob-progress" aria-label={t(`${SETUP.length}단계 중 ${setupIdx + 1}단계`, `Step ${setupIdx + 1} of ${SETUP.length}`)}>
            {SETUP.map((s, i) => (
              <i key={s} className={i <= setupIdx ? "on" : ""} />
            ))}
          </div>
        )}
        {!quiet ? (
          <button className="ob-skip" onClick={skip}>
            {t("건너뛰기", "Skip")}
          </button>
        ) : (
          <span />
        )}
      </header>

      <main className="ob-body" key={step}>
        {step === "welcome" && <Welcome onEmail={() => go("email")} onSocial={() => go("name")} />}
        {step === "email" && <EmailStep value={p.email} onChange={(v) => set("email", v)} onNext={() => go("code")} onBack={back} />}
        {step === "code" && <CodeStep email={p.email} onNext={() => go("name")} onBack={back} />}
        {step === "name" && (
          <Ask title={t("어떻게 불러드릴까요?", "What should I call you?")} sub={t("대화할 때 이 이름으로 불러요.", "I will use this name when we talk.")}>
            <form
              className="ob-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (p.name.trim()) go("experience");
              }}
            >
              <input className="ob-input" autoFocus value={p.name} onChange={(e) => set("name", e.target.value)} placeholder={t("이름", "Name")} aria-label={t("이름", "Name")} maxLength={20} />
              <button className="btn-dark wide" disabled={!p.name.trim()}>
                {t("다음", "Next")}
              </button>
            </form>
          </Ask>
        )}
        {step === "experience" && (
          <Ask title={t("투자는 얼마나 해보셨어요?", "How long have you been investing?")} sub={t("설명을 얼마나 쉽게 할지 정하는 데 써요.", "This sets how simply I explain things.")}>
            <Choices
              options={[
                ["new", t("처음이에요", "I'm new"), t("용어부터 쉽게 알려드릴게요", "I will start from the basics")],
                ["mid", t("1~3년", "1 to 3 years"), t("핵심만 짚어드릴게요", "I will stick to the key points")],
                ["pro", t("3년 이상", "Over 3 years"), t("숫자와 근거 위주로 말할게요", "Numbers and evidence first")],
              ]}
              value={p.experience}
              onPick={(v) => {
                set("experience", v as Profile["experience"]);
                window.setTimeout(() => go("assets"), 180);
              }}
            />
          </Ask>
        )}
        {step === "assets" && (
          <Ask title={t("주로 무엇에 투자하세요?", "What do you mostly invest in?")} sub={t("여러 개 골라도 돼요. 브리핑에 반영해요.", "Pick as many as you like. Your briefing follows them.")}>
            <div className="ob-chips">
              {ASSET_OPTIONS.map(([id, ko, en]) => {
                const on = p.assets.includes(id);
                return (
                  <button key={id} className={`ob-chip${on ? " is-on" : ""}`} aria-pressed={on} onClick={() => set("assets", on ? p.assets.filter((x) => x !== id) : [...p.assets, id])}>
                    {on && <IconCheck size={16} />}
                    {t(ko, en)}
                  </button>
                );
              })}
            </div>
            <button className="btn-dark wide" disabled={!p.assets.length} onClick={() => go("risk")}>
              {t("다음", "Next")}
            </button>
          </Ask>
        )}
        {step === "risk" && (
          <Ask title={t("한 달에 10%가 빠지면 어떻게 하세요?", "What do you do when you're down 10% in a month?")} sub={t("정답은 없어요. 경고를 얼마나 자주 할지 정해요.", "No right answer. It sets how often I warn you.")}>
            <Choices
              options={[
                ["sell", t("바로 팔아요", "I sell"), t("작은 변동에도 미리 알려드릴게요", "I will flag small moves early")],
                ["hold", t("지켜봐요", "I wait"), t("큰 변동만 알려드릴게요", "I will only flag big moves")],
                ["buy", t("더 사요", "I buy more"), t("기회일 때 알려드릴게요", "I will tell you when it looks like a chance")],
              ]}
              value={p.risk}
              onPick={(v) => {
                set("risk", v as Profile["risk"]);
                window.setTimeout(() => go("briefing"), 180);
              }}
            />
          </Ask>
        )}
        {step === "briefing" && (
          <Ask title={t("언제 먼저 말을 걸까요?", "When should I speak first?")} sub={t("그날 중요한 일정을 쉬운 말로 정리해서 알려드려요.", "I sum up what matters that day in plain words.")}>
            <div className="ob-times">
              {["07:00", "08:00", "09:00", "12:00", "21:00"].map((x) => (
                <button key={x} className={`ob-chip${p.briefing === x ? " is-on" : ""}`} onClick={() => set("briefing", x)}>
                  {timeLabel(x)}
                </button>
              ))}
            </div>
            <div className="ob-preview">
              <div className="ob-preview-head">
                <span className="logo-dot" /> Banns · {timeLabel(p.briefing)}
              </div>
              {t(
                `${p.name || "회원"}님, 오늘 밤 10시 30분에 미국 물가 발표가 있어요. ETH 롱 증거금을 미리 확인해 둘까요?`,
                `${p.name || "Hi"}, US inflation data lands at 10:30 tonight. Want to check the margin on your ETH long first?`,
              )}
            </div>
            <button className="btn-dark wide" onClick={() => go("limit")}>
              {t("다음", "Next")}
            </button>
          </Ask>
        )}
        {step === "limit" && (
          <Ask
            title={t("하루에 얼마까지 나가도 될까요?", "How much may leave in one day?")}
            sub={t("내 계정 밖으로 나가는 돈의 하루 한도예요. 금고에 기록되고, 넘는 송금은 금고가 막아요.", "The most that can leave your accounts in a day. It is written into your vault, and transfers above it are refused.")}
          >
            <div className="ob-limits" role="radiogroup" aria-label={t("하루 한도", "Daily limit")}>
              {[100, 500, 1000, 3000].map((n) => (
                <button key={n} role="radio" aria-checked={p.dailyLimit === n} className={`ob-limit${p.dailyLimit === n ? " is-on" : ""}`} onClick={() => set("dailyLimit", n)}>
                  <b>{num(n)}</b>
                  <span>{t("USDC / 하루", "USDC / day")}</span>
                </button>
              ))}
            </div>
            <ul className="ob-rules">
              <li>
                <IconShield size={18} /> {t("처음 보내는 주소는 한도 안이어도 물어봐요", "A new address always gets a second look")}
              </li>
              <li>
                <IconFinger size={18} /> {t("승인은 길게 눌러서, 이 기기의 키로 서명해요", "You approve with a long press, signed by this device's key")}
              </li>
            </ul>
            <button className="btn-dark wide" onClick={() => go("creating")}>
              {t("내 금고 만들기", "Create my vault")}
            </button>
          </Ask>
        )}
        {step === "creating" && <Creating limit={p.dailyLimit} onDone={() => setStep("done")} />}
        {step === "done" && (
          <div className="ob-done">
            <div className="ob-check">
              <IconCheck size={30} />
            </div>
            <h1>{t(`준비됐어요, ${p.name || "회원"}님`, `All set, ${p.name || "friend"}`)}</h1>
            <p className="muted">
              {t(`${timeLabel(p.briefing)}에 첫 브리핑을 보내드릴게요.`, `Your first briefing arrives at ${timeLabel(p.briefing)}.`)}
              <br />
              {t(`하루 한도 ${num(p.dailyLimit)} USDC. 규칙은 언제든 말로 더할 수 있어요.`, `Daily limit ${num(p.dailyLimit)} USDC. Add more rules any time, in plain words.`)}
            </p>
            <button className="btn-dark wide" autoFocus onClick={() => onDone({ ...p, name: p.name || guest })}>
              {t("시작하기", "Get started")}
            </button>
          </div>
        )}
      </main>
    </div>
  );
}

function Creating({ limit, onDone }: { limit: number; onDone: () => void }) {
  const [at, setAt] = useState(0);
  const steps = [
    t("이 기기에 서명 키 만들기", "Creating a signing key on this device"),
    t("BNB Chain에 내 금고 만들기", "Creating your vault on BNB Chain"),
    t(`하루 한도 ${num(limit)} USDC 기록하기`, `Writing the ${num(limit)} USDC daily limit`),
  ];
  useEffect(() => {
    const id = window.setTimeout(() => (at >= steps.length ? onDone() : setAt((x) => x + 1)), at >= steps.length ? 350 : 800);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at]);
  return (
    <div className="ob-done">
      <div className="vault-build" aria-hidden="true">
        <span className="vault-gem big" />
      </div>
      <h1>{t("금고를 만들고 있어요", "Building your vault")}</h1>
      <ol className="run-steps" aria-live="polite">
        {steps.map((s, i) => (
          <li key={s} className={i < at ? "is-done" : i === at ? "is-now" : ""}>
            <span className="run-dot">{i < at ? <IconCheck size={13} /> : null}</span>
            {s}
          </li>
        ))}
      </ol>
    </div>
  );
}

function Welcome({ onEmail, onSocial }: { onEmail: () => void; onSocial: () => void }) {
  return (
    <div className="ob-welcome">
      <div className="ob-hero">
        <Character color="#f3ba2f" size={156} listening />
        <h1>Banns</h1>
        <p>{t("내가 말로 정한 규칙을, 체인이 대신 지켜주는 AI 비서", "The AI assistant whose rules are kept by the chain, not by the AI")}</p>
        <ul className="ob-points">
          <li>
            <IconCheck size={15} /> {t("먼저 알려줘요", "Speaks first")}
          </li>
          <li>
            <IconCheck size={15} /> {t("실행 전엔 꼭 물어봐요", "Always asks before acting")}
          </li>
          <li>
            <IconCheck size={15} /> {t("AI가 속아도 금고가 막아요", "The vault refuses even if the AI is fooled")}
          </li>
        </ul>
      </div>
      <div className="ob-actions">
        <button className="btn-outline wide" onClick={onSocial}>
          <span className="ob-social">G</span> {t("Google로 계속하기", "Continue with Google")}
        </button>
        <button className="btn-outline wide" onClick={onSocial}>
          <span className="ob-social">A</span> {t("Apple로 계속하기", "Continue with Apple")}
        </button>
        <button className="btn-dark wide" onClick={onEmail}>
          {t("이메일로 계속하기", "Continue with email")}
        </button>
        <p className="ob-terms">
          {getLang() === "ko" ? (
            <>
              계속하면 <u>이용약관</u>과 <u>개인정보 처리방침</u>에 동의하게 돼요.
            </>
          ) : (
            <>
              By continuing you agree to the <u>Terms</u> and <u>Privacy Policy</u>.
            </>
          )}
        </p>
      </div>
    </div>
  );
}

function EmailStep({ value, onChange, onNext, onBack }: { value: string; onChange: (v: string) => void; onNext: () => void; onBack: () => void }) {
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
  const [touched, setTouched] = useState(false);
  return (
    <Ask title={t("이메일로 시작하기", "Start with email")} sub={t("로그인 코드를 보내드릴게요. 비밀번호는 필요 없어요.", "I will send a sign-in code. No password needed.")}>
      <form
        className="ob-form"
        onSubmit={(e) => {
          e.preventDefault();
          setTouched(true);
          if (valid) onNext();
        }}
      >
        <label className="ob-label" htmlFor="ob-email">
          {t("이메일", "Email")}
        </label>
        <input
          id="ob-email"
          className={`ob-input${touched && !valid ? " is-error" : ""}`}
          type="email"
          inputMode="email"
          autoComplete="email"
          autoFocus
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={() => setTouched(true)}
          placeholder="name@example.com"
        />
        {touched && !valid && <p className="ob-error">{t("이메일 주소를 다시 확인해 주세요.", "Please check the email address.")}</p>}
        <button className="btn-dark wide" disabled={!value}>
          {t("코드 받기", "Send code")}
        </button>
        <button type="button" className="btn-outline wide" onClick={onBack}>
          {t("뒤로", "Back")}
        </button>
      </form>
    </Ask>
  );
}

function CodeStep({ email, onNext, onBack }: { email: string; onNext: () => void; onBack: () => void }) {
  const [digits, setDigits] = useState<string[]>(Array(6).fill(""));
  const [wait, setWait] = useState(30);
  const [checking, setChecking] = useState(false);
  const refs = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => {
    refs.current[0]?.focus();
  }, []);
  useEffect(() => {
    if (wait <= 0) return;
    const id = window.setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  const full = digits.every((d) => d);
  useEffect(() => {
    if (!full) return;
    setChecking(true);
    const id = window.setTimeout(onNext, 700);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [full]);

  const put = (i: number, raw: string) => {
    const nums = raw.replace(/\D/g, "");
    if (!nums) {
      setDigits((d) => d.map((x, j) => (j === i ? "" : x)));
      return;
    }
    setDigits((d) => {
      const next = [...d];
      for (let k = 0; k < nums.length && i + k < 6; k++) next[i + k] = nums[k];
      return next;
    });
    refs.current[Math.min(5, i + nums.length)]?.focus();
  };

  const box = (i: number) => (
    <input
      key={i}
      ref={(el) => {
        refs.current[i] = el;
      }}
      className="ob-digit"
      inputMode="numeric"
      autoComplete={i === 0 ? "one-time-code" : "off"}
      maxLength={6}
      value={digits[i]}
      aria-label={t(`${i + 1}번째 숫자`, `Digit ${i + 1}`)}
      onChange={(e) => put(i, e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Backspace" && !digits[i] && i > 0) refs.current[i - 1]?.focus();
      }}
      onFocus={(e) => e.target.select()}
    />
  );

  return (
    <Ask
      title={t("메일함을 확인해 주세요", "Check your inbox")}
      sub={
        getLang() === "ko" ? (
          <>
            <b>{email}</b>로 6자리 코드를 보냈어요. 몇 분 안에 오지 않으면 스팸함도 확인해 주세요.
          </>
        ) : (
          <>
            I sent a 6-digit code to <b>{email}</b>. If it does not arrive in a few minutes, check spam.
          </>
        )
      }
    >
      <div className="ob-code">
        {[0, 1, 2].map(box)}
        <span className="ob-dash" aria-hidden="true" />
        {[3, 4, 5].map(box)}
      </div>
      <p className="ob-hint">{t("미리보기 버전에서는 아무 숫자 6자리나 넣으면 돼요.", "In this preview build any 6 digits will work.")}</p>
      <button className="btn-dark wide" disabled={!full || checking} onClick={onNext}>
        {checking ? t("확인 중…", "Checking…") : t("확인", "Verify")}
      </button>
      <button className="btn-outline wide" disabled={wait > 0} onClick={() => setWait(30)}>
        {wait > 0 ? t(`${wait}초 후 다시 보내기`, `Resend in ${wait}s`) : t("코드 다시 보내기", "Resend code")}
      </button>
      <button className="ob-link" onClick={onBack}>
        {t("이메일 바꾸기", "Change email")}
      </button>
    </Ask>
  );
}

function Ask({ title, sub, children }: { title: string; sub: ReactNode; children: ReactNode }) {
  return (
    <div className="ob-ask">
      <h1>{title}</h1>
      <p className="ob-sub">{sub}</p>
      {children}
    </div>
  );
}

function Choices({ options, value, onPick }: { options: [string, string, string][]; value: string; onPick: (v: string) => void }) {
  return (
    <div className="ob-choices" role="radiogroup">
      {options.map(([id, label, note]) => (
        <button key={id} role="radio" aria-checked={value === id} className={`ob-choice${value === id ? " is-on" : ""}`} onClick={() => onPick(id)}>
          <span>
            <b>{label}</b>
            <small>{note}</small>
          </span>
          <span className="ob-radio">{value === id && <IconArrowUp size={14} style={{ transform: "rotate(90deg)" }} />}</span>
        </button>
      ))}
    </div>
  );
}
